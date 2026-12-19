import { Intro, SiteAction, Workflow } from "../sections";

export const metadata = { title: "How it works" };

export default function HowItWorks() {
  return <>
    <Intro eyebrow="How it works" title="Follow a reading through EquipSense">
      A score describes the current input. A person reviews the evidence and decides whether a work order is needed.
    </Intro>
    <div className="page-wrap site-section"><Workflow /></div>
    <SiteAction />
  </>;
}
