import { Features, Intro, SiteAction } from "../sections";

export const metadata = { title: "Features" };

export default function FeaturePage() {
  return <>
    <Intro eyebrow="Features" title="One workspace for equipment and service">
      Open any tool below after signing in. Your role determines which records you can change.
    </Intro>
    <div className="page-wrap site-section"><Features /></div>
    <SiteAction />
  </>;
}
