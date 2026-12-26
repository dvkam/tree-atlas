import { useQuery } from "@tanstack/react-query";
import type { Dataset } from "./domain.ts";
import { qualityCard } from "./quality-card.ts";
import { dimensions } from "./measurement-quality.ts";
import { number } from "./record-format.ts";

const labels = { height: "Height", crown: "Crown", circumference: "Girth" };
const format = (n: number) => number.format(n);

export function InventoryCoverage({ dataset }: { dataset: Dataset }) {
  const result = useQuery({
    queryKey: ["quality-v1", dataset.release, dataset.sha256],
    queryFn: async ({ signal }) => {
      const url = new URL("data/quality-v1/" + dataset.release + ".json", document.baseURI);
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error("Missing quality card.");
      return qualityCard(await response.json(), dataset);
    },
    retry: false,
    staleTime: Infinity,
  });
  if (!result.data)
    return (
      <output>
        {result.isError
          ? "Coverage counts are unavailable for this version."
          : "Loading coverage counts…"}
      </output>
    );
  const c = result.data;
  return (
    <section className="inventory-coverage" aria-label="Inventory coverage">
      <h3>What these records include</h3>
      <p>
        {format(c.located)} with a map position · {format(c.records - c.located)} without one.{" "}
        {format(c.species)} have a species name, {format(c.location)} a place name and{" "}
        {format(c.tag)} a tag.
      </p>
      <p>
        {c.observed === 0 ? (
          "No dated observations."
        ) : (
          <>
            Dated observations cover {format(c.observed)} records ({c.first}
            {c.first === c.last ? null : <> to {c.last}</>}).
          </>
        )}
        {c.invalidDates > 0 && <> Excluded {format(c.invalidDates)} suspect dates.</>}
      </p>
      <p>
        Recorded status · {format(c.existing)} existing · {format(c.removed)} removed ·{" "}
        {format(c.publisherOnly)} publisher label only · {format(c.unknown)} unknown.
      </p>
      <table>
        <caption>Measurement counts</caption>
        <thead>
          <tr>
            <th scope="col">Field</th>
            <th scope="col">Usable</th>
            <th scope="col">Unknown</th>
            <th scope="col">Suspect</th>
          </tr>
        </thead>
        <tbody>
          {dimensions.map((key) => (
            <tr key={key}>
              <th scope="row">{labels[key]}</th>
              <td>{format(c[key].usable)}</td>
              <td>{format(c[key].unknown)}</td>
              <td>{format(c[key].suspect)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        The check flags heights and crown diameters above 100 m and trunk circumferences above 3,000
        cm. Values that pass this check may still contain errors.
      </p>
    </section>
  );
}
