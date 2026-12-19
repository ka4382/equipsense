import { dataset } from "@/lib/utils";
import { Intro } from "../sections";
import { Results } from "./results";

export const metadata = { title: "Model performance" };

export default function ModelPerformance() {
  return <>
    <Intro eyebrow="Model performance" title="How well does the classifier detect failures?">
      The benchmark uses <a href={dataset} className="text-link">UCI AI4I 2020</a>, a synthetic dataset with a minority failure class.
    </Intro>
    <div className="page-wrap site-section"><Results /></div>
  </>;
}
