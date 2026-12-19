"use client";

import { useQuery } from "@tanstack/react-query";
import { get } from "@/lib/api";
import type { Benchmark } from "@/lib/contracts";
import { Issue, Loading } from "@/components/ui/states";

function percent(value: number) { return (value * 100).toFixed(1) + "%"; }

export function Results() {
  const query = useQuery({
    queryKey: ["benchmark"],
    queryFn: ({ signal }) => get<Benchmark>("/model/metrics", {}, signal),
    staleTime: 60_000,
  });
  if (query.error) return <Issue error={query.error} retry={query.refetch} />;
  if (!query.data) return <Loading label="Reading evaluation results" />;
  const { dataset_size, model, version, threshold, split, validation, test, latency } = query.data;
  const [[tn, fp], [fn, tp]] = test.confusion_matrix;
  const metrics = [
    ["Precision", test.precision],
    ["Recall", test.recall],
    ["F1", test.f1],
    ["Average precision", test.average_precision],
  ] as const;
  return <div className="benchmark">
    <h2>Held-out test results</h2>
    <p>{model} · {version} · Classification threshold <strong>{threshold.toPrecision(4)}</strong></p>
    <dl>{metrics.map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{percent(value)}</dd></div>)}
    </dl>
    <div className="benchmark-grid">
      <section>
        <h3>Experiment design</h3>
        <p>The stratified split contains {dataset_size.toLocaleString("en-US")} records. Training uses {split.train} rows, validation uses {split.validation} and the untouched test split contains {split.test}.</p>
        <p>Inputs are product type, air and process temperatures, rotational speed, torque and tool wear. Identifiers and individual failure labels are excluded. The validation criterion weights recall more than precision using F2.</p>
      </section>
      <section>
        <h3>Test confusion matrix</h3>
        <table aria-label="Test confusion matrix">
          <thead><tr><th>Observed</th><th>Predicted normal</th><th>Predicted failure</th></tr></thead>
          <tbody>
            <tr><th>Normal</th><td>{tn}</td><td>{fp}</td></tr>
            <tr><th>Failure</th><td>{fn}</td><td>{tp}</td></tr>
          </tbody>
        </table>
        <p>The model missed {fn} failures and flagged {fp} normal readings.</p>
      </section>
    </div>
    <h2>Validation comparison</h2>
    <p>Rows describe validation runs. Only the selected model was evaluated on the test partition.</p>
    <div className="model-table" role="region" aria-label="Validation comparison" tabIndex={0}>
      <table>
        <thead><tr><th>Model</th><th>Features</th><th>Threshold</th><th>Precision</th><th>Recall</th><th>F1</th><th>F2</th><th>Avg. precision</th></tr></thead>
        <tbody>
          {validation.map((row) => <tr key={row.model + row.features}>
            <th>{row.model}</th><td>{row.features}</td><td>{row.threshold.toPrecision(4)}</td>
            <td>{percent(row.precision)}</td><td>{percent(row.recall)}</td><td>{percent(row.f1)}</td>
            <td>{percent(row.f2)}</td><td>{percent(row.average_precision)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    <div className="benchmark-grid">
      <section><h3>Local inference</h3>
        <p>Across {latency.samples} observations, median latency was {latency.median_ms.toFixed(2)} ms and the 95th percentile was {latency.p95_ms.toFixed(2)} ms. Batch throughput was {Math.round(latency.batch_rows_per_second).toLocaleString("en-US")} rows per second.</p>
      </section>
      <section><h3>Limits of the benchmark</h3>
        <p>The classifier scores a single observation. Its score is uncalibrated. These results cannot establish an equipment failure date or the performance of a deployed monitoring system.</p>
      </section>
    </div>
  </div>;
}
