-- Existing PRs need a fresh sync before they can be merged.
ALTER TABLE github_pr ADD COLUMN head_sha TEXT;
