import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type LibraryApp, TINY_PNG } from "./library-app.ts";

/**
 * The first rows of files.html, sorted by cycles; the other rows of the 48 are generated after them.
 * Columns: coupon_id, batch, stress_max_mpa, r_ratio, cycles, failure_mode, temp_c.
 */
const SHOWN = [
  "BJ-B2-07,B2,61.5,0.1,0,interface,23.1",
  "BJ-B2-11,B2,58.0,0.1,0,,",
  "BJ-B1-03,B1,60.0,0.1,4870,interface,23.0",
  "BJ-B2-02,B2,56.0,0.1,9320,interface,23.2",
  "BJ-B3-01,B3,54.0,0.1,15610,interface,22.9",
  "BJ-B1-05,B1,52.0,0.1,22940,cohesive,23.0",
  "BJ-B2-05,B2,50.0,0.1,38400,interface,23.1",
  "BJ-B3-06,B3,48.0,0.1,61250,interface,23.3",
  "BJ-B3-04,B3,46.0,0.1,97800,cohesive,23.3",
  "BJ-B1-02,B1,44.0,0.1,154300,interface,23.0",
  "BJ-B1-04,B1,42.0,0.1,301900,interface,23.1",
  "BJ-B3-10,B3,40.0,0.1,389100,substrate,23.4",
  "BJ-B1-01,B1,38.0,0.1,523400,cohesive,22.9",
  "BJ-B2-09,B2,36.0,0.1,1204000,substrate,23.2",
];

/** 48 rows and 7 columns, as files.html shows them. Generated rows only fill the count; the mockup draws 14. */
export function couponsCsv(): string {
  const rows = [...SHOWN];
  for (let index = rows.length; index < 48; index++) {
    const batch = `B${(index % 3) + 1}`;
    const stress = (36 + (index % 11) * 2.5).toFixed(1);
    const mode = index % 4 === 0 ? "cohesive" : index % 7 === 0 ? "substrate" : "interface";
    rows.push(
      `BJ-${batch}-${String(index).padStart(2, "0")},${batch},${stress},0.1,${1_300_000 + index * 1000},${mode},${index === 20 || index === 33 ? "" : "23.2"}`,
    );
  }
  return `coupon_id,batch,stress_max_mpa,r_ratio,cycles,failure_mode,temp_c\n${rows.join("\n")}\n`;
}

/** The sample project of files.html: the 7-column coupons table and an image to keep open beside it. */
export async function seedFilesParity(app: LibraryApp): Promise<void> {
  const project = app.fixture.projectDir;
  await mkdir(join(project, "figures"), { recursive: true });
  await writeFile(join(project, "data", "coupons.csv"), couponsCsv());
  await writeFile(join(project, "figures", "setup.png"), Buffer.from(TINY_PNG, "base64"));
}

/** The state files.html draws: coupons.csv and setup.png are open, and coupons.csv is the one being read. */
export async function openFilesParity(page: Page): Promise<void> {
  const tree = page.getByRole("tree", { name: "Project files" });
  await tree.getByRole("treeitem", { name: /^data\// }).click();
  await tree.getByRole("treeitem", { name: /^coupons\.csv/ }).click();
  await tree.getByRole("treeitem", { name: /^figures\// }).click();
  await tree.getByRole("treeitem", { name: /^setup\.png/ }).click();
  await page.getByRole("tab", { name: /^setup\.png/ }).waitFor();
  await tree.getByRole("treeitem", { name: /^coupons\.csv/ }).click();
  await page.getByRole("heading", { level: 1, name: /coupons\.csv/ }).waitFor();
}
