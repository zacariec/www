import { useEffect, useState } from "react";
import { useClient, type BlockAnnotationProps } from "sanity";
import { buildReferences } from "../lib/references";
import { projectBody } from "../lib/sanity/queries";
import type { SanityContentNode } from "../lib/sanity/types";

export function CitationAnnotation(props: BlockAnnotationProps) {
  return (
    <span>
      <u>{props.renderDefault(props)}</u>
      <sup aria-hidden style={{ border: "1px solid", padding: "0 2px" }}>
        ↗
      </sup>
    </span>
  );
}
export function SourceUses({ document }: { document: { displayed: { _id: string } } }) {
  const client = useClient({ apiVersion: "2025-02-19" });
  const id = document.displayed._id.replace(/^drafts\./, "");
  const [posts, setPosts] = useState<
    { _id: string; title: string; content: SanityContentNode[] }[]
  >([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    // Draft references should remain visible to editors, including before first publication.
    const projection = projectBody(true);
    client
      .fetch(
        `*[_type=="sessionTape" && references($id)] | order(title){_id,title,${projection}}`,
        { id },
        { perspective: "drafts", signal: controller.signal },
      )
      .then((result) => {
        if (!controller.signal.aborted) {
          setPosts(result);
          setError("");
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [client, id]);
  return (
    <section style={{ padding: 24 }}>
      {error || (
        <ul>
          {posts.map((p) => {
            const use = buildReferences(p.content || []).entries.get(id);
            return (
              <li key={p._id}>
                {p.title}
                <ul>
                  {use?.placements.map((place, i) => (
                    <li key={i}>
                      {place.paragraph && "¶" + String(place.paragraph).padStart(2, "0")}{" "}
                      {place.quote && "“" + place.quote + "”"}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
