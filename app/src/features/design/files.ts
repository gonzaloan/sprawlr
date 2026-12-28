// The files a design becomes, under what they are: a dozen paths in a row are read one by one.

export interface CodeFile {
  path: string;
  content: string;
}

export interface FileGroup {
  label: string;
  files: { path: string; name: string }[];
}

const FOLDERS = [
  { folder: "terraform/", label: "Terraform" },
  { folder: "cloudformation/", label: "CloudFormation" },
  { folder: "functions/", label: "Functions" },
];
/** The README, which says it. */
const ABOUT = "README";
/** In the download, and not here to read: the drawing itself, which is on screen, and what git leaves out. */
const UNLISTED = /^design\.json$|(^|\/)\.gitignore$/;

/** `functions/audit/index.mjs` is the audit function; `terraform/orders.tf` is orders.tf. */
const nameIn = (folder: string, path: string) => {
  const rest = path.slice(folder.length);
  return folder === "functions/" ? rest.replace(/\/index\.(mjs|py)$/, "") : rest;
};

export function fileGroups(all: CodeFile[]): FileGroup[] {
  const files = all.filter((f) => !UNLISTED.test(f.path));
  const groups = FOLDERS.map(({ folder, label }) => ({
    label,
    files: files.filter((f) => f.path.startsWith(folder)).map((f) => ({ path: f.path, name: nameIn(folder, f.path) })),
  }));
  const about = files.filter((f) => !FOLDERS.some(({ folder }) => f.path.startsWith(folder))).map((f) => ({ path: f.path, name: f.path }));
  return [...groups, { label: ABOUT, files: about }].filter((g) => g.files.length > 0);
}

/** What only prepares the ground: the providers, the upload of the functions' code, what is ignored or printed. */
const SETUP = /^terraform\/(providers\.tf|code\.tf|outputs\.tf|\.gitignore)$/;

/** The code opens on the resources: that is what the drawing became. */
export const firstShown = <F extends CodeFile>(files: F[]): F | undefined => files.find((f) => f.path.startsWith("terraform/") && !SETUP.test(f.path)) ?? files[0];
