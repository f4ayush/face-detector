import { describeRules, type ValidationRules } from '@photo-validator/shared';
import { Section } from './Section';

export function Requirements({ rules }: { rules: ValidationRules }) {
  return (
    <Section
      title="Photo Requirements"
      collapsible
      defaultOpen={false}
      badge={
        <span
          className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-accept-500 text-[10px] text-white"
          aria-hidden
        >
          ✓
        </span>
      }
    >
      <ul className="grid gap-2 text-sm text-neutral-700 sm:grid-cols-2">
        {describeRules(rules).map((rule) => (
          <li key={rule} className="flex items-start gap-2">
            <span className="mt-0.5 text-accept-600" aria-hidden>
              ✓
            </span>
            {rule}
          </li>
        ))}
      </ul>
    </Section>
  );
}
