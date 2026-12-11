import type { LessonPlan } from '../types';

export function PlanStrip({ plan }: { plan?: LessonPlan }) {
  if (!plan) return null;
  return (
    <div className="plan-strip">
      <span className="plan-goal" title={plan.goal}>{plan.goal}</span>
      <div className="plan-steps">
        {plan.steps.map((s, i) => (
          <span key={i} className={`plan-step ${s.status}`} title={s.title}>
            <span className="dot" />
            {s.title}
          </span>
        ))}
      </div>
    </div>
  );
}
