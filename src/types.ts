export type Language = "javascript" | "typescript" | "python";

export type MutantSeverity = "critical" | "high" | "medium" | "low";

export type MutantCategory =
  | "security"
  | "boundary"
  | "logic"
  | "return"
  | "async"
  | "arithmetic";

export type MutantStatus =
  | "killed"
  | "survived"
  | "timeout"
  | "error"
  | "skipped";

export type TheaterSeverity = "critical" | "high" | "medium";

export type TheaterRuleId =
  | "TH-001"
  | "TH-002"
  | "TH-003"
  | "TH-004"
  | "TH-005"
  | "TH-006"
  | "TH-007"
  | "TH-008"
  | "TH-009"
  | "TH-010"
  | "TH-011"
  | "TH-012"
  | "TH-013"
  | "TH-014";

export interface TheaterFinding {
  id: string;
  ruleId: TheaterRuleId;
  ruleName: string;
  severity: TheaterSeverity;
  file: string;
  line: number;
  testName?: string;
  message: string;
  snippet: string;
  remediation: string;
}

export interface MutantSite {
  id: string;
  file: string;
  language: Language;
  line: number;
  column: number;
  endColumn: number;
  operator: string;
  category: MutantCategory;
  severity: MutantSeverity;
  enclosingSymbol: string;
  originalLine: string;
  mutatedLine: string;
  originalSlice: string;
  mutatedSlice: string;
  description: string;
  securityContext?: string;
}

export interface KillTestSuggestion {
  mutantId: string;
  title: string;
  explanation: string;
  targetTestFile: string;
  code: string;
}

export interface MutantResult {
  mutant: MutantSite;
  status: MutantStatus;
  durationMs: number;
  exitCode: number | null;
  outputSnippet?: string;
  suggestion?: KillTestSuggestion;
}

export interface FileAutopsy {
  file: string;
  language: Language;
  sourceLines: string[];
  totalMutants: number;
  killed: number;
  survived: number;
  timeout: number;
  errors: number;
  honestyScore: number;
  securityScore: number | null;
  results: MutantResult[];
}

export interface RunnerInfo {
  name: string;
  command: string;
  detectedFrom: string;
  language: "js" | "python" | "custom";
}

export interface AutopsySummary {
  honestyScore: number;
  securityScore: number | null;
  theaterPenalty: number;
  verdict: "VERIFIED" | "SUSPICIOUS" | "BLUFFING";
  totalMutants: number;
  killed: number;
  survived: number;
  timeout: number;
  errors: number;
  securityTotal: number;
  securityKilled: number;
  securitySurvived: number;
  theaterCount: number;
  theaterCritical: number;
  theaterHigh: number;
  theaterMedium: number;
  baselineDurationMs: number;
  totalDurationMs: number;
  filesAnalyzed: number;
  testFilesAudited: number;
}

export interface AutopsyReport {
  version: string;
  generatedAt: string;
  rootDir: string;
  mode: "run" | "diff" | "audit" | "demo";
  diffBase?: string;
  runner?: RunnerInfo;
  summary: AutopsySummary;
  files: FileAutopsy[];
  theaterFindings: TheaterFinding[];
  survivors: MutantResult[];
}

export interface RunOptions {
  rootDir: string;
  targets?: string[];
  diffBase?: string;
  diffLinesByFile?: Map<string, Set<number>>;
  runnerCommand?: string;
  concurrency?: number;
  maxMutants?: number;
  timeoutMultiplier?: number;
  minTimeoutMs?: number;
  failUnder?: number;
  mode?: "run" | "diff" | "audit" | "demo";
  includeTheater?: boolean;
  mutantIds?: Set<string>;
  onProgress?: (event: AutopsyProgressEvent) => void;
}

export type AutopsyProgressEvent =
  | { type: "stage"; stage: string; message: string }
  | { type: "baseline_start"; command: string }
  | { type: "baseline_done"; passed: boolean; durationMs: number; output?: string }
  | { type: "mutants_generated"; total: number; files: number; securityCount: number }
  | { type: "mutant_start"; index: number; total: number; mutant: MutantSite }
  | { type: "mutant_done"; index: number; total: number; result: MutantResult }
  | { type: "theater_done"; findings: number }
  | { type: "complete"; report: AutopsyReport };
