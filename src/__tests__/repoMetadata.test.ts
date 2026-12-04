/**
 * The vanity generators in rust/ and typescript/ live in this repository, so
 * their package metadata and their READMEs' clone instructions have to point
 * here. They used to name a GitHub account that does not exist, which made
 * the first step of both READMEs (`git clone ...`) fail.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "..", "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

const rootPackage = JSON.parse(read("package.json")) as {
  repository: { url: string };
};
// "git+https://github.com/owner/repo.git" -> "https://github.com/owner/repo"
const REPOSITORY = rootPackage.repository.url
  .replace(/^git\+/, "")
  .replace(/\.git$/, "");

describe("vanity generator metadata points at this repository", () => {
  it("has a GitHub repository to compare against", () => {
    expect(REPOSITORY).toMatch(/^https:\/\/github\.com\/[^/]+\/[^/]+$/);
  });

  it("rust/Cargo.toml", () => {
    const repository = /^repository\s*=\s*"([^"]+)"/m.exec(read("rust/Cargo.toml"));
    expect(repository?.[1]).toBe(REPOSITORY);
  });

  it("typescript/package.json", () => {
    const manifest = JSON.parse(read("typescript/package.json")) as {
      repository: { url: string; directory?: string };
    };
    expect(manifest.repository.url).toBe(REPOSITORY);
    expect(manifest.repository.directory).toBe("typescript");
  });

  it.each(["rust/README.md", "typescript/README.md"])(
    "%s clones this repository",
    (readme) => {
      const clones = [...read(readme).matchAll(/git clone (\S+)/g)].map(
        (match) => match[1],
      );
      expect(clones.length).toBeGreaterThan(0);
      for (const url of clones) expect(url).toBe(`${REPOSITORY}.git`);
    },
  );
});
