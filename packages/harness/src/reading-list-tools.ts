/** The agent's door to what the person marked to read or as read, and what they take from each work (ADR-0096). It only reads. */
import type { NotebookTool } from "./notebook-tools.js";
import { toolResult } from "./tool-result.js";

export interface ReadingListItem {
  readonly ref: string;
  readonly title: string;
  readonly state?: "to_read" | "read";
  readonly takeaway?: string;
}

export const readingListTools = (
  list: () => Promise<readonly ReadingListItem[]>,
): readonly NotebookTool[] => [
  {
    name: "reading_list",
    label: "Read what the person has to read, and what they took from the rest",
    description:
      "Read what the person marked in their library: the works `to_read`, the ones `read`, and in `takeaway`, in their own words, what they take from each. Read it when you propose what to read next, when you write or argue with their sources, and when they ask what they have read. A takeaway is the person's reading of the work, not a quotation of it: to state what the work says, search its text and cite the passage, and say it when the two do not agree. A work that is not here was not marked, which is not that it was not read. Only the person marks a work and writes what they take from it, in Library, in the details of the reference.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    execute: async () => {
      const works = await list();
      return toolResult({ status: works.length === 0 ? "nothing_marked" : "marked", works });
    },
  },
];
