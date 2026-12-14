# Paper source probe, 2026-12-14 (10 papers: 9 arXiv + Universal Brain Model)

Status (2026-12-14, ecb98a80): IN FLIGHT. Probe findings for the paper-analyzer build (units 1 and 3+, branch feat/paper-deck-unit1).

Raw responses and samples were saved in the session scratchpad (temporary) and are not in the repo; this file holds the findings.

## Coverage
| Source | Coverage | Notes |
|---|---|---|
| HF /api/papers/{id} | 9/9 arXiv | githubRepo+stars, projectPage, ai_summary and keywords (5/9), mediaUrls mp4/gif/png (7/9), linked models/datasets/spaces (3/9). 500 req / 5 min. No comments endpoint. No X links on HF pages. |
| paperswithcode.co /api/v1/papers/{arxiv_id} | 10/10 (UBM only by internal id) | tldr, abstract, citation_count, tasks, methods (with trend_score; links to recent models such as SAM 3, Wan, Gemma 4, DINOv3), organizations, HF urls, suggested_questions, trending_rank (mostly null). Sub-resources /papers/{internal_id}/repositories, /project-pages, /related (4 similar papers + score), /methods. x-threads is POST only. 120 req/min; 429 when bursting. search= works on titles, not arXiv ids. Lists non-arXiv papers (UBM PDF on GitHub). |
| X threads | 2 clear author tweets + 1 lab account in 10 | Never linked from HF, PwC, READMEs or project pages. Found only via Firecrawl search site:x.com, mostly aggregators. api.fxtwitter.com works with no key: text, likes, video mp4 + duration; /2/thread/{id} gives the full thread (UBM: 14 tweets, 85 s video). |
| Project pages | 8/9 embed mp4 | A second video source, never YouTube. |
| arXiv abs + /html/{id} | 9/9 | Sections, figures with captions, tables, MathML. 225 KB to 2.1 MB. 3 s spacing. |
| intuitivepapers.ai | 0/10 | Plain curl works; a curated library of 168 explainers by slug, newest from 2606. No coverage of current papers. |
| paperdigest.org | 1/9, title only | Listing needs Firecrawl scrape with waitFor. Per-paper pages are behind a bot check (curl and Firecrawl). robots asks for a 3 s delay. |
| Semantic Scholar | none | 429 without a key. |

## Which sources need Firecrawl
- Firecrawl search: finding an author's X thread from a title.
- Firecrawl scrape: the paperdigest daily listing.
- Plain fetch is enough for HF, PwC, arXiv, fxtwitter and intuitivepapers.

## Implications, stated as data only
- The richest per-paper text is arXiv HTML (sections, figure captions) plus the HF ai_summary and keywords plus the PwC tldr, methods and related papers.
- Links to new models and techniques come from PwC methods (trend_score) and HF linked models.
- Video comes from HF mediaUrls (7/9), project pages (8/9) and author X threads (rare, found by search).
- paperdigest and intuitivepapers add almost nothing for current papers.
