/** Renders the ring that a spinning light orbits around the model icon while a reply streams. */

export function SparkOutline() {
  return (
    <span className="token-flow-model-spark" aria-hidden="true">
      <span className="token-flow-model-spark-ring">
        <span className="token-flow-model-spark-beam" />
      </span>
    </span>
  );
}
