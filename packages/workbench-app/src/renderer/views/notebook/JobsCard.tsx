import { Icon } from "../../ui/Icon";
import { Unavailable } from "../../ui/Unavailable";

/** The jobs lane (ADR-0043, ADR-0053): the server has no jobs, so the card says so and draws no job. */
export function JobsCard() {
  return (
    <section className="card jobs-card" aria-labelledby="jobs-title">
      <div className="jobs-head">
        <Icon name="clock" />
        <h3 className="card-title" id="jobs-title">
          Jobs
        </h3>
      </div>
      <Unavailable title="Jobs">
        The server runs no long jobs yet, so there is no state, deadline, harvest or output to open.
      </Unavailable>
    </section>
  );
}
