// Practice items: hand-written in the course YAML, or produced by generators.
export type AnswerKind = 'text' | 'ip' | 'prefix' | 'number' | 'mac' | 'ipv6' | 'list' | 'kubectl';

export interface LabCheck {
  node: string;
  command: string; // read-only command run through the lab helper
  expect: string; // regex that must match the output
  absent?: boolean; // true: the regex must NOT match
  label: string; // what this check proves, shown to the learner
}

export interface PracticeItem {
  id: string; // stable id; generated items: gen:<type>:<seed>
  type: 'mcq' | 'short' | 'free' | 'lab' | 'multi' | 'match' | 'order';
  prompt: string; // markdown
  options?: string[]; // mcq, multi; match: the right-hand side, shuffled
  pairs?: [string, string][]; // match (content): left -> right
  steps?: string[]; // order (content): the steps in the right order
  lefts?: string[]; // match: the left-hand side, in order
  answer?: number | number[] | string | string[]; // mcq: index; multi: right indexes; match: option index per left; short: accepted answers
  kind?: AnswerKind; // short: how to compare
  explain?: string; // shown after answering
  rubric?: string; // free: what a good answer contains (tutor grades)
  points?: string[]; // free (Prove it): the key points a good explanation makes, ticked off when graded
  lab?: string; // lab: lab template id
  checks?: LabCheck[]; // lab: auto-checks
  start?: string; // lab: the device whose console opens first
  task?: string; // lab on a real cluster: the setup task the lab helper runs before the learner starts (default: guessed from the prompt)
  hints?: string[];
  tags?: string[];
  level?: number; // 1 recall, 2 apply, 3 read/build, 4 troubleshoot (default: guessed)
  topology?: string; // built-in topology id shown with the item (default: the module's)
  // Deep-understanding fields (question redesign, 2026-12):
  shape?: Shape; // what kind of thinking the item asks for
  concept?: string; // the idea it tests; a miss comes back as another item on the same concept
  notes?: string[]; // mcq/multi: per option (same order as options), the misconception behind a wrong pick
  read?: string; // heading of the lesson section it tests
  chain?: string; // multi-step item: id of the parent, steps follow each other
  step?: number; // 1-based step in the chain
  of?: number; // number of steps in the chain
  parts?: Partial<PracticeItem>[]; // content only: steps on one exhibit, expanded at load
  source?: string; // generated (bank) items: the template that made it
}

export const SHAPES = ['recall', 'predict', 'explain', 'diagnose', 'justify', 'compare', 'order', 'fix', 'teach', 'build'] as const;
export type Shape = (typeof SHAPES)[number];
