import { Check } from "lucide-react";
import { planFeatureGroups } from "../../content/planFeatures";

export function PlanFeatureList() {
  return (
    <div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {planFeatureGroups().map(({ title, items }) => (
          <section key={title} className="rounded-[22px] border border-[#dfe7e2] bg-white p-6 text-left">
            <h3 className="text-lg font-bold text-[#0a0a0b]">{title}</h3>
            <ul className="mt-4 space-y-3">
              {items.map(({ name, needs }) => (
                <li key={name} className="flex gap-3 text-[15px] leading-6 text-[#1f2937]">
                  <Check aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-[#15803d]" />
                  <span>{name}{needs && <small className="block text-[13px] text-[#4b5563]">Needs: {needs}</small>}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="mt-5 text-sm leading-6 text-[#4b5563]">&ldquo;Needs&rdquo; is an account or approval you add yourself. Its provider may charge separately. &ldquo;AI key&rdquo; means your own key or AI credits, when they are offered on your account.</p>
    </div>
  );
}

/** Names only, for the landing page. */
export function PlanFeatureNames() {
  return (
    <dl className="grid gap-x-10 gap-y-8 text-left md:grid-cols-2 xl:grid-cols-3">
      {planFeatureGroups().map(({ title, items }) => (
        <div key={title}>
          <dt className="text-lg font-bold text-[#0a0a0b]">{title}</dt>
          <dd><ul className="mt-3 flex flex-wrap gap-2">{items.map(({ name }) => <li key={name} className="rounded-full border border-[#dfe7e2] bg-white px-3 py-1.5 text-sm text-[#1f2937]">{name}</li>)}</ul></dd>
        </div>
      ))}
    </dl>
  );
}
