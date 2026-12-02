# Publish to GitHub manually

The local workspace used for the audit supplied a read-only `.git` directory. Run the following from this repository in a terminal where Git metadata is writable. Review staged files before committing. The local `.env` and runtime artifacts should be ignored.

```sh
git init -b main
git status --short --ignored
git check-ignore .env node_modules/ dist/ test-results/ uploads/ private-documents/
git add -- .dockerignore .env.example .gitignore .prettierignore .prettierrc.json \
  AGENTS.md Dockerfile PROGRESS.md README.md README.uk.md compose.yaml docs \
  eslint.config.js index.html nginx.conf package.json package-lock.json playwright.config.ts \
  scripts server tests tsconfig.json vite.config.ts web
git diff --cached --stat
git diff --cached --check
git diff --cached --name-only
git commit -m "Build Docuflow AI and audit document extraction"
```

Create an empty GitHub repository using the visibility you intend. If it is empty and this checkout has no remote called `origin`, substitute your GitHub account name in these commands:

```sh
git remote add origin git@github.com:YOUR_USERNAME/docuflow-ai.git
git push -u origin main
```

Check the remote and repository visibility before pushing. Add a license if you intend to grant reuse rights. Review private-data handling, hosting configuration, backups and release scope before publishing a live service.
