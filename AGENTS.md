# AI Agent & Engineering Instructions: Obsidian Knowledge Architecture

This repository operates as an **In-Place Obsidian Vault**. All architectural decisions, domain concepts, specifications, and execution plans are interconnected via bi-directional links to ensure transparent traceability in the Obsidian Graph View.

---

## 1. Core Document Structure

```text
plookpinto/
├── MOC.md                    # Master Map of Content (Central Hub Node)
├── GLOSSARY.md               # Domain Vocabulary & Official Terms
├── docs/
│   ├── adr/                  # Architecture Decision Records (0001 - 00XX)
│   └── *-SPEC.md             # Functional & Technical Specifications
└── AGENTS.md                 # Agent protocols (This file)
```

---

## 2. Mandatory Rules for Future Work (Continuous Linking Protocol)

Whenever creating, modifying, or refactoring documentation, ADRs, or specifications:

### Rule 2.1: Always Include YAML Frontmatter
Every markdown document MUST start with standard frontmatter:
```yaml
---
title: "Document Title"
type: adr | spec | plan | guide | hub
status: accepted | proposed | active | draft
tags:
  - adr # (or spec, plan, glossary, etc.)
  - domain
  - frontend # (or backend, database, security)
created: YYYY-MM-DD
related:
  - "[[MOC]]"
  - "[[GLOSSARY]]"
  - "[[related-doc-name]]"
---
```

### Rule 2.2: Use Obsidian Wikilinks for Cross-References
- Use `[[DocumentName|Display Text]]` or `[[DocumentName]]` instead of raw URLs or bare file paths.
- When referencing a domain term that exists in `GLOSSARY.md`, link to the anchor: `[[GLOSSARY#Term Name|Term Name]]`.
- When an ADR depends on or supersedes another ADR, explicitly link them: `[[0001-web-admin-architecture|ADR 0001]]`.

### Rule 2.3: Keep `MOC.md` Updated
- When a new ADR (`docs/adr/00XX-*.md`) is created, add an entry to the ADR table in `[[MOC]]`.
- When a new Technical Spec or Master Plan is introduced, add it under the corresponding category in `[[MOC]]`.

### Rule 2.4: Domain Vocabulary Enforcement
- Consult `[[GLOSSARY]]` before naming database columns, UI routes, or system roles.
- Do not introduce conflicting or deprecated terms (e.g. use **Pinto Agri-Hub** instead of Backoffice; use **Shop Review** instead of KYC Check).
