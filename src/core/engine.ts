import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  AutopsyReport,
  AutopsySummary,
  FileAutopsy,
  Language,
  MutantResult,
  MutantSite,
  RunOptions,
  RunnerInfo,
  TheaterFinding,
} from "../types.js";
import { detectLanguage, detectRunner, discoverFiles, getGitDiff } from "./discovery.js";
import { applyMutantToSource, generateMutantsForSource } from "./mutators.js";
import { SandboxPool, executeCommand } from "./sandbox.js";
import { synthesizeKillTest } from "./synthesizer.js";
import { auditRepositoryTheater } from "./theater.js";

export const TESTBLUFF_VERSION = "0.1.1";

function computeVerdict(
  honestyScore: number,
  securityScore: number | null,
  theaterCritical: number
): "VERIFIED" | "SUSPICIOUS" | "BLUFFING" {
  if (theaterCritical > 0) return "BLUFFING";
  if (securityScore !== null && securityScore < 80) return "BLUFFING";
  if (honestyScore < 65) return "BLUFFING";
  if (honestyScore < 85 || (securityScore !== null && securityScore < 100)) return "SUSPICIOUS";
  return "VERIFIED";
}

function summarizeResults(
  fileAutopsies: FileAutopsy[],
  theaterFindings: TheaterFinding[],
  baselineDurationMs: number,
  totalDurationMs: number,
  testFilesAudited: number
): AutopsySummary {
  let totalMutants = 0;
  let killed = 0;
  let survived = 0;
  let timeout = 0;
  let errors = 0;
  let securityTotal = 0;
  let securityKilled = 0;
  let securitySurvived = 0;

  for (const fa of fileAutopsies) {
    totalMutants += fa.totalMutants;
    killed += fa.killed;
    survived += fa.survived;
    timeout += fa.timeout;
    errors += fa.errors;
    for (const r of fa.results) {
      if (r.mutant.category === "security") {
        securityTotal++;
        if (r.status === "killed" || r.status === "timeout") {
          securityKilled++;
        } else if (r.status === "survived") {
          securitySurvived++;
        }
      }
    }
  }

  const theaterCritical = theaterFindings.filter((f) => f.severity === "critical").length;
  const theaterHigh = theaterFindings.filter((f) => f.severity === "high").length;
  const theaterMedium = theaterFindings.filter((f) => f.severity === "medium").length;

  const effectiveTotal = killed + survived + timeout;
  const rawMutationScore =
    effectiveTotal > 0 ? ((killed + timeout) / effectiveTotal) * 100 : 100;

  // Theater penalty reduces honesty score when tests contain fake/gaming patterns
  const theaterPenalty = Math.min(40, theaterCritical * 10 + theaterHigh * 5 + theaterMedium * 2);
  const honestyScore = Math.max(0, Math.round((rawMutationScore - theaterPenalty) * 10) / 10);

  const securityEffective = securityKilled + securitySurvived;
  const securityScore =
    securityEffective > 0 ? Math.round((securityKilled / securityEffective) * 1000) / 10 : null;

  return {
    honestyScore,
    securityScore,
    theaterPenalty,
    verdict: computeVerdict(honestyScore, securityScore, theaterCritical),
    totalMutants,
    killed,
    survived,
    timeout,
    errors,
    securityTotal,
    securityKilled,
    securitySurvived,
    theaterCount: theaterFindings.length,
    theaterCritical,
    theaterHigh,
    theaterMedium,
    baselineDurationMs,
    totalDurationMs,
    filesAnalyzed: fileAutopsies.length,
    testFilesAudited,
  };
}

export async function runAutopsy(options: RunOptions): Promise<AutopsyReport> {
  const startedAt = Date.now();
  const rootDir = path.resolve(options.rootDir);
  const mode = options.mode ?? (options.diffBase ? "diff" : "run");
  const emit = options.onProgress;

  emit?.({ type: "stage", stage: "discover", message: "Scanning repository source and test files..." });
  const discovered = discoverFiles(rootDir, options.targets);

  // Git diff data (used for diff-scoped mutation AND diff-sabotage theater rules)
  let diffLinesByFile = options.diffLinesByFile;
  let rawDiff = "";
  if (mode === "diff" || options.diffBase !== undefined) {
    const gitDiff = getGitDiff(rootDir, options.diffBase);
    rawDiff = gitDiff.rawDiff;
    if (!diffLinesByFile) {
      diffLinesByFile = gitDiff.changedLinesByFile;
    }
  } else {
    // Still capture working-tree diff passively for TH-009..TH-012 theater detection
    rawDiff = getGitDiff(rootDir).rawDiff;
  }

  // Phase 1: Static Test-Theater & Diff-Sabotage Audit
  let theaterFindings: TheaterFinding[] = [];
  if (options.includeTheater !== false) {
    emit?.({ type: "stage", stage: "theater", message: `Auditing ${discovered.testFiles.length} test files for test theater...` });
    theaterFindings = auditRepositoryTheater(rootDir, discovered.testFiles, rawDiff);
    emit?.({ type: "theater_done", findings: theaterFindings.length });
  }

  // If audit-only mode, finish without executing mutants
  if (mode === "audit") {
    const summary = summarizeResults(
      [],
      theaterFindings,
      0,
      Date.now() - startedAt,
      discovered.testFiles.length
    );
    const report: AutopsyReport = {
      version: TESTBLUFF_VERSION,
      generatedAt: new Date().toISOString(),
      rootDir,
      mode,
      diffBase: options.diffBase,
      summary,
      files: [],
      theaterFindings,
      survivors: [],
    };
    emit?.({ type: "complete", report });
    return report;
  }

  // Determine test runner
  const runner: RunnerInfo | null = detectRunner(rootDir, options.runnerCommand);
  if (!runner) {
    throw new Error(
      `Could not detect a test runner in "${rootDir}". Pass one explicitly with --runner "<command>".`
    );
  }

  // Build candidate mutants across target source files
  const sourceCache = new Map<string, { content: string; language: Language }>();
  const allMutants: MutantSite[] = [];
  const maxMutants = options.maxMutants ?? 60;

  for (const rel of discovered.sourceFiles) {
    if (diffLinesByFile && diffLinesByFile.size > 0 && !diffLinesByFile.has(rel)) {
      continue;
    }
    const abs = path.join(rootDir, rel);
    const lang = detectLanguage(rel);
    if (!lang || !fs.existsSync(abs)) continue;
    const content = fs.readFileSync(abs, "utf8");
    sourceCache.set(rel, { content, language: lang });

    const allowedLines = diffLinesByFile?.get(rel);
    const sites = generateMutantsForSource(rel, content, lang, { allowedLines });
    for (const site of sites) {
      if (options.mutantIds && !options.mutantIds.has(site.id)) {
        continue;
      }
      allMutants.push(site);
    }
  }

  // Prioritize security-critical mutants globally with round-robin fairness across files per severity tier
  const selectBalancedMutants = (mutants: MutantSite[], limit: number): MutantSite[] => {
    if (mutants.length <= limit) return mutants;
    const tiers: Array<MutantSite["severity"]> = ["critical", "high", "medium", "low"];
    const picked: MutantSite[] = [];
    for (const tier of tiers) {
      const byFileTier = new Map<string, MutantSite[]>();
      for (const m of mutants) {
        if (m.severity !== tier) continue;
        let arr = byFileTier.get(m.file);
        if (!arr) {
          arr = [];
          byFileTier.set(m.file, arr);
        }
        arr.push(m);
      }
      const queues = Array.from(byFileTier.values());
      let progress = true;
      while (progress && picked.length < limit) {
        progress = false;
        for (const q of queues) {
          const next = q.shift();
          if (next) {
            picked.push(next);
            progress = true;
            if (picked.length >= limit) break;
          }
        }
      }
      if (picked.length >= limit) break;
    }
    return picked;
  };

  const selectedMutants = options.mutantIds
    ? allMutants
    : selectBalancedMutants(allMutants, maxMutants);
  const securityCount = selectedMutants.filter((m) => m.category === "security").length;

  emit?.({
    type: "mutants_generated",
    total: selectedMutants.length,
    files: sourceCache.size,
    securityCount,
  });

  if (selectedMutants.length === 0) {
    const summary = summarizeResults(
      [],
      theaterFindings,
      0,
      Date.now() - startedAt,
      discovered.testFiles.length
    );
    const report: AutopsyReport = {
      version: TESTBLUFF_VERSION,
      generatedAt: new Date().toISOString(),
      rootDir,
      mode,
      diffBase: options.diffBase,
      runner,
      summary,
      files: [],
      theaterFindings,
      survivors: [],
    };
    emit?.({ type: "complete", report });
    return report;
  }

  // Phase 2: Baseline Verification in an isolated shadow sandbox
  const cpuCount = Math.max(1, os.cpus().length);
  const concurrency = Math.max(
    1,
    Math.min(options.concurrency ?? Math.min(4, cpuCount), selectedMutants.length)
  );

  emit?.({
    type: "stage",
    stage: "sandbox",
    message: `Provisioning ${concurrency} isolated shadow sandbox${concurrency > 1 ? "es" : ""}...`,
  });

  const pool = SandboxPool.create(rootDir, concurrency);
  const resultsById = new Map<string, MutantResult>();

  try {
    emit?.({ type: "baseline_start", command: runner.command });
    const baselineSlot = pool.slots[0]!;
    const baselineTimeout = Math.max(30_000, options.minTimeoutMs ?? 5_000);
    const baseline = await baselineSlot.run(runner.command, baselineTimeout);
    const baselinePassed = !baseline.timedOut && baseline.exitCode === 0;
    emit?.({
      type: "baseline_done",
      passed: baselinePassed,
      durationMs: baseline.durationMs,
      output: baseline.output,
    });

    if (!baselinePassed) {
      throw new Error(
        `Baseline test suite failed before injecting any mutants (exit code ${baseline.exitCode ?? "timeout"}).\n` +
          `Command: ${runner.command}\n` +
          `Output:\n${baseline.output.slice(0, 1200)}`
      );
    }

    const timeoutMultiplier = options.timeoutMultiplier ?? 4;
    const minTimeoutMs = options.minTimeoutMs ?? 4_000;
    const mutantTimeoutMs = Math.max(minTimeoutMs, Math.round(baseline.durationMs * timeoutMultiplier));

    // Phase 3: Parallel Mutation Execution across shadow slots
    emit?.({
      type: "stage",
      stage: "mutate",
      message: `Injecting ${selectedMutants.length} mutants across ${concurrency} parallel sandboxes (timeout ${mutantTimeoutMs}ms)...`,
    });

    let cursor = 0;
    let completed = 0;

    const worker = async (slotIndex: number): Promise<void> => {
      const slot = pool.slots[slotIndex]!;
      while (true) {
        const myIndex = cursor++;
        if (myIndex >= selectedMutants.length) break;
        const mutant = selectedMutants[myIndex]!;
        const cached = sourceCache.get(mutant.file);
        if (!cached) continue;

        emit?.({
          type: "mutant_start",
          index: myIndex + 1,
          total: selectedMutants.length,
          mutant,
        });

        let result: MutantResult;
        try {
          const mutatedSource = applyMutantToSource(cached.content, mutant);
          slot.writeRelative(mutant.file, mutatedSource);
          const execRes = await slot.run(runner.command, mutantTimeoutMs);

          let status: MutantResult["status"];
          if (execRes.timedOut) {
            status = "timeout";
          } else if (execRes.exitCode === 0) {
            status = "survived";
          } else {
            status = "killed";
          }

          result = {
            mutant,
            status,
            durationMs: execRes.durationMs,
            exitCode: execRes.exitCode,
            outputSnippet: execRes.output ? execRes.output.slice(0, 500) : undefined,
            suggestion: status === "survived" ? synthesizeKillTest(mutant) : undefined,
          };
        } catch (err) {
          result = {
            mutant,
            status: "error",
            durationMs: 0,
            exitCode: null,
            outputSnippet: err instanceof Error ? err.message : String(err),
          };
        } finally {
          // Restore pristine original file in this worker slot before next mutant!
          slot.writeRelative(mutant.file, cached.content);
        }

        resultsById.set(mutant.id, result);
        completed++;
        emit?.({
          type: "mutant_done",
          index: completed,
          total: selectedMutants.length,
          result,
        });
      }
    };

    await Promise.all(pool.slots.map((_, idx) => worker(idx)));

    // Assemble per-file autopsies
    const byFile = new Map<string, MutantResult[]>();
    for (const mutant of selectedMutants) {
      const res = resultsById.get(mutant.id);
      if (!res) continue;
      let list = byFile.get(mutant.file);
      if (!list) {
        list = [];
        byFile.set(mutant.file, list);
      }
      list.push(res);
    }

    const fileAutopsies: FileAutopsy[] = [];
    for (const [file, results] of byFile.entries()) {
      const cached = sourceCache.get(file)!;
      const killed = results.filter((r) => r.status === "killed").length;
      const survived = results.filter((r) => r.status === "survived").length;
      const timeout = results.filter((r) => r.status === "timeout").length;
      const errors = results.filter((r) => r.status === "error").length;
      const eff = killed + survived + timeout;
      const honestyScore = eff > 0 ? Math.round(((killed + timeout) / eff) * 1000) / 10 : 100;

      const secResults = results.filter((r) => r.mutant.category === "security");
      const secKilled = secResults.filter((r) => r.status === "killed" || r.status === "timeout").length;
      const secSurv = secResults.filter((r) => r.status === "survived").length;
      const secEff = secKilled + secSurv;
      const securityScore = secEff > 0 ? Math.round((secKilled / secEff) * 1000) / 10 : null;

      fileAutopsies.push({
        file,
        language: cached.language,
        sourceLines: cached.content.split(/\r?\n/),
        totalMutants: results.length,
        killed,
        survived,
        timeout,
        errors,
        honestyScore,
        securityScore,
        results,
      });
    }

    fileAutopsies.sort((a, b) => a.honestyScore - b.honestyScore || b.survived - a.survived);

    const sevWeight = { critical: 0, high: 1, medium: 2, low: 3 } as const;
    const survivors = Array.from(resultsById.values())
      .filter((r) => r.status === "survived")
      .sort((a, b) => {
        const d = sevWeight[a.mutant.severity] - sevWeight[b.mutant.severity];
        if (d !== 0) return d;
        return a.mutant.file.localeCompare(b.mutant.file) || a.mutant.line - b.mutant.line;
      });

    const summary = summarizeResults(
      fileAutopsies,
      theaterFindings,
      baseline.durationMs,
      Date.now() - startedAt,
      discovered.testFiles.length
    );

    const report: AutopsyReport = {
      version: TESTBLUFF_VERSION,
      generatedAt: new Date().toISOString(),
      rootDir,
      mode,
      diffBase: options.diffBase,
      runner,
      summary,
      files: fileAutopsies,
      theaterFindings,
      survivors,
    };

    emit?.({ type: "complete", report });
    return report;
  } finally {
    pool.cleanup();
  }
}

export async function runBaselineCheck(rootDir: string, runnerCommand?: string): Promise<{
  runner: RunnerInfo;
  passed: boolean;
  durationMs: number;
  output: string;
}> {
  const runner = detectRunner(rootDir, runnerCommand);
  if (!runner) {
    throw new Error(`No test runner detected in ${rootDir}`);
  }
  const res = await executeCommand(runner.command, rootDir, 30_000);
  return {
    runner,
    passed: !res.timedOut && res.exitCode === 0,
    durationMs: res.durationMs,
    output: res.output,
  };
}
