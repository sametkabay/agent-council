interface ReplayViewProps {
  title: string;
  body: string;
}

/** M3 plays `agent-council/demo-session` recordings through the same reducer as a live session. */
export function ReplayView({ title, body }: ReplayViewProps) {
  return (
    <section className="panel" data-slot="replay">
      <h2>{title}</h2>
      <p>{body}</p>
    </section>
  );
}
