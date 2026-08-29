/**
 * The after-action report, rendered with the derived/authored distinction on
 * the face of every section.
 *
 * A reader must be able to tell in one glance which paragraphs are a person's
 * judgement and which were reconstructed from the recorded stream, because the
 * two support completely different weight. A derived section shows the
 * sequences it was built from; an authored section shows who wrote it.
 */
import type { ReactElement } from "react";
import type { AarSection, AfterActionReport } from "./aar-model";

function SourceBadge({ source }: { source: AarSection["source"] }): ReactElement {
  return (
    <span
      className="aa-source"
      data-source={source}
      title={
        source === "derived"
          ? "Reconstructed from the recorded event stream. The sequences it was built from are listed."
          : "Written by a named person. It is judgement, not a system finding."
      }
    >
      {source === "derived" ? "DERIVED" : "AUTHORED"}
    </span>
  );
}

function TimelineTable({ section }: { section: AarSection }): ReactElement | null {
  if (section.timeline.length === 0) return null;
  return (
    <div className="aa-table-wrap">
      <table className="aa-table">
        <caption>
          Chronology, ordered by recorded sequence. The device-clock column is evidence, never an
          ordering key.
        </caption>
        <thead>
          <tr>
            <th scope="col">Seq</th>
            <th scope="col">Device clock</th>
            <th scope="col">Actor</th>
            <th scope="col">Role</th>
            <th scope="col">Notable activity</th>
          </tr>
        </thead>
        <tbody>
          {section.timeline.map((row, i) => (
            <tr key={String(row.seq) + ":" + String(i)}>
              <td>{row.seq}</td>
              <td>
                {row.occurredAt === null ? (
                  <span className="aa-late">not recorded</span>
                ) : (
                  <>
                    {row.occurredAt}
                    {row.clockPrecedesEarlierEntry ? (
                      <>
                        {" "}
                        <span
                          className="aa-late"
                          title="This entry's device clock runs behind an entry recorded before it. The row stays where the recorded sequence puts it."
                        >
                          clock behind an earlier entry
                        </span>
                      </>
                    ) : null}
                  </>
                )}
              </td>
              <td>{row.actor}</td>
              <td>{row.role}</td>
              <td>{row.what}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DocumentsTable({ section }: { section: AarSection }): ReactElement | null {
  if (section.documents.length === 0) return null;
  return (
    <div className="aa-table-wrap">
      <table className="aa-table">
        <caption>Evidence pack</caption>
        <thead>
          <tr>
            <th scope="col">Document</th>
            <th scope="col">Present</th>
            <th scope="col">Detail</th>
          </tr>
        </thead>
        <tbody>
          {section.documents.map((doc) => (
            <tr key={doc.id}>
              <td>{doc.title}</td>
              <td>{doc.present ? "yes" : "no — see detail"}</td>
              <td>{doc.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SmartTable({ section }: { section: AarSection }): ReactElement | null {
  if (section.smartItems.length === 0) return null;
  return (
    <div className="aa-table-wrap">
      <table className="aa-table">
        <caption>Action plan. Each item is owned, measurable and dated.</caption>
        <thead>
          <tr>
            <th scope="col">Ref</th>
            <th scope="col">Action</th>
            <th scope="col">Owner</th>
            <th scope="col">How it is measured</th>
            <th scope="col">Due</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {section.smartItems.map((item) => (
            <tr key={item.id}>
              <td>{item.id}</td>
              <td>{item.action}</td>
              <td>{item.owner}</td>
              <td>{item.measure}</td>
              <td>{item.due}</td>
              <td>{item.status.replace(/_/g, " ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AarView({ aar }: { aar: AfterActionReport }): ReactElement {
  return (
    <section className="aa-section" id="aar">
      <h2>After-action report</h2>
      <p className="aa-blurb">
        The six sections of the standard after-action report. Sections 2 and 6 are reconstructed
        from the recorded stream and carry the sequences they came from. Sections 1, 3, 4 and 5 were
        written by {aar.authoredBy} ({aar.authoredRole}) and are judgement, not system findings.
        Section 4 is framed around process rather than individuals, per the reference contract;
        names appear in the derived chronology only because an activity log requires an actor on
        every row.
      </p>
      {aar.sections.map((section) => (
        <article className="aa-aar-section" key={section.n}>
          <div className="aa-aar-head">
            <h3>
              {section.n}. {section.title}
            </h3>
            <SourceBadge source={section.source} />
          </div>
          <p className="aa-guidance">{section.guidance}</p>
          {section.paragraphs.map((paragraph, i) => (
            <p key={String(i)}>{paragraph}</p>
          ))}
          {section.bullets.length > 0 ? (
            <ul>
              {section.bullets.map((bullet, i) => (
                <li key={String(i)}>{bullet}</li>
              ))}
            </ul>
          ) : null}
          <TimelineTable section={section} />
          <DocumentsTable section={section} />
          <SmartTable section={section} />
          {section.source === "derived" && section.inputSeqs.length > 0 ? (
            <p className="aa-guidance">
              Built from {String(section.inputSeqs.length)} recorded sequence(s), from{" "}
              {String(Math.min(...section.inputSeqs))} to {String(Math.max(...section.inputSeqs))}.
            </p>
          ) : null}
        </article>
      ))}
    </section>
  );
}
