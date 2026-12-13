// Practice items: hand-written in the course YAML, or produced by generators.
export type AnswerKind = 'text' | 'ip' | 'prefix' | 'number' | 'mac' | 'ipv6' | 'list';

export interface LabCheck {
  node: string;
  command: string; // read-only command run through the lab helper
  expect: string; // regex that must match the output
  absent?: boolean; // true: the regex must NOT match
  label: string; // what this check proves, shown to the learner
}

export interface PracticeItem {
  id: string; // stable id; generated items: gen:<type>:<seed>
  type: 'mcq' | 'short' | 'free' | 'lab' | 'multi' | 'match';
  prompt: string; // markdown
  options?: string[]; // mcq, multi; match: the right-hand side, shuffled
  pairs?: [string, string][]; // match (content): left -> right
  lefts?: string[]; // match: the left-hand side, in order
  answer?: number | number[] | string | string[]; // mcq: index; multi: right indexes; match: option index per left; short: accepted answers
  kind?: AnswerKind; // short: how to compare
  explain?: string; // shown after answering
  rubric?: string; // free: what a good answer contains (tutor grades)
  lab?: string; // lab: lab template id
  checks?: LabCheck[]; // lab: auto-checks
  start?: string; // lab: the device whose console opens first (default: guessed from the prompt)
  hints?: string[];
  tags?: string[];
  level?: number; // 1 recall, 2 apply, 3 read/build, 4 troubleshoot (default: guessed)
  topology?: string; // built-in topology id shown with the item (default: the module's)
}
