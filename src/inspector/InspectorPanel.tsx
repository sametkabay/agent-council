interface InspectorPanelProps {
  title: string;
  body: string;
}

/** M3 fills this with the call inspector and the filtered event log. */
export function InspectorPanel({ title, body }: InspectorPanelProps) {
  return (
    <section className="panel" data-slot="inspector">
      <h2>{title}</h2>
      <p>{body}</p>
    </section>
  );
}
