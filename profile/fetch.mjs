// Reads public data from the GitHub GraphQL API and saves profile/data/github.json.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await readFile(join(here, "config.json"), "utf8"));
const token = process.env.PROFILE_TOKEN || process.env.GITHUB_TOKEN;

if (!token) {
  console.log("No GITHUB_TOKEN or PROFILE_TOKEN set. Skipping fetch; cards will use sample data.");
  process.exit(0);
}

const query = `
query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    following { totalCount }
    repositories(ownerAffiliations: OWNER, isFork: false, first: 100) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 10, orderBy: {field: SIZE, direction: DESC}) {
          edges { size node { name } }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

try {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json", "User-Agent": "profile-cards" },
    body: JSON.stringify({ query, variables: { login: config.username } })
  });
  const json = await res.json();
  if (!res.ok || json.errors || !json.data?.user) {
    console.log("GitHub API did not return data:", JSON.stringify(json.errors || json.message || res.status));
    process.exit(0);
  }
  const u = json.data.user;
  const langs = {};
  let stars = 0;
  for (const r of u.repositories.nodes) {
    stars += r.stargazerCount;
    for (const e of r.languages.edges) langs[e.node.name] = (langs[e.node.name] || 0) + e.size;
  }
  const cc = u.contributionsCollection;
  const days = cc.contributionCalendar.weeks.flatMap((w) => w.contributionDays);
  const out = {
    fetchedAt: new Date().toISOString(),
    followers: u.followers.totalCount,
    following: u.following.totalCount,
    repos: u.repositories.totalCount,
    stars,
    commits: cc.totalCommitContributions,
    prs: cc.totalPullRequestContributions,
    issues: cc.totalIssueContributions,
    totalContributions: cc.contributionCalendar.totalContributions,
    days,
    languages: langs
  };
  await mkdir(join(here, "data"), { recursive: true });
  await writeFile(join(here, "data/github.json"), JSON.stringify(out, null, 1));
  console.log(`Saved data: ${days.length} days, ${out.repos} repos, ${out.commits} commits.`);
} catch (err) {
  console.log("Fetch failed:", err.message);
  process.exit(0);
}
