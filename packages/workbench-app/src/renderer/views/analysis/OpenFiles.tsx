import { Trans, useLingui } from "@lingui/react/macro";
import { goFile } from "../../route";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";

/** Opens what a job left in the project: the file, or the one that is chosen of several. */
export function OpenFiles({
  name,
  files,
}: {
  name: string;
  files: readonly { readonly path: string; readonly bytes: number }[];
}) {
  const { t } = useLingui();
  const [first] = files;
  if (first === undefined) return null;
  const opening = (
    <>
      <Icon name="folder-open" />
      <Trans>Open its files</Trans>
    </>
  );
  return files.length === 1 ? (
    <button
      className="btn btn-sm"
      type="button"
      title={first.path}
      onClick={() => goFile(first.path)}
    >
      {opening}
    </button>
  ) : (
    <MenuButton
      look="analysis"
      className="btn btn-sm"
      label={t`Files of ${name}`}
      rows={() =>
        files.map((file) => ({
          label: file.path,
          hint: size(file.bytes),
          run: () => goFile(file.path),
        }))
      }
    >
      {opening}
    </MenuButton>
  );
}
