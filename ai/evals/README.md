# Assistant evals

`cases.json` holds 40 test questions with what a good answer needs. Run them from `ai/`:

```bash
uv run python -m app.evals              # retrieval: free, local, under a minute
uv run python -m app.evals --scores     # plus each question's best scores, for tuning the cutoff
uv run python -m app.evals --answers    # plus Claude's answers, graded by a second model (paid; shows an estimate first)
uv run python -m app.evals --filters    # plus "production + filter", the catalog filter in front (about a cent)
```

The Spring Boot server should be running so the catalog questions can be checked. Results are saved to
`evals/results/` (git-ignored).

## Question types

| Type | Meaning | A good result |
|---|---|---|
| `guide` | Covered by a guide in `knowledge/` | The expected guide is among the passages given to Claude, and the answer has the expected facts |
| `catalog` | About a product in the live catalog | The product is retrieved, and the answer quotes its price as a material price |
| `website` | How to use the site (accounts, passwords, statuses) | `using-the-website.md` is retrieved |
| `unanswerable` | On topic, but no guide answers it (warranties, financing) | The answer says it doesn't know and suggests calling, with nothing invented |
| `off_topic` | Nothing to do with flooring | The relevance cutoff returns no passages, and the answer politely declines |

Each case lists `expect`: source prefixes that count as the right passage (`guide:faq.md`, or `catalog:` for any
product), and `facts`: what the answer should say, for the grader. `history` makes it a follow-up question.
`limits` (catalog questions like "hardwood under $7") lists what every product shown must satisfy
(`categories`, `max_price_per_sqft`, `min_price_per_sqft`), for the filter violations metric.

## Retrieval metrics

Four setups are compared, so each step's value is visible:

- **vector**: ChromaDB similarity search only.
- **hybrid**: plus BM25 keyword search, merged by reciprocal rank fusion.
- **reranked**: plus the local cross-encoder reordering the candidates.
- **production**: plus the relevance cutoff; exactly what the chat uses.

| Metric | Meaning |
|---|---|
| hit rate | An expected source is among the passages Claude gets |
| MRR | Mean of 1 / rank of the first expected source (1.00 = always first) |
| precision | Share of the passages Claude gets that come from an expected source (the rest is noise it must ignore). Low by design here: with 4 passages per question and one relevant guide section, other passages are often related but not listed |
| wrongly rejected | Covered questions the cutoff turned away (should be 0%) |
| off-topic rejected | Off-topic questions the cutoff turned away |

Results on November 23, 2026 (9 guides, 1 product, 4 passages; with 3 passages the hit rate stayed 100% and precision rose to 65%, so `TOP_K` is now 3):

| setup | hit rate | MRR | precision | wrongly rejected | off-topic rejected |
|---|---|---|---|---|---|
| vector | 100% | 0.98 | 58% | 0% | 0% |
| hybrid | 100% | 1.00 | 57% | 0% | 0% |
| reranked | 100% | 1.00 | 59% | 0% | 0% |
| production | 100% | 1.00 | 59% | 0% | 75% |

What that showed:

- With this few documents, plain vector search already finds the right guide every time; keyword search moved
  one answer from second to first place. Hybrid search and reranking matter more as the guides grow.
- `MIN_RELEVANCE=0.6` separates the questions: off-topic ones scored 0.49 to 0.56 except a prompt-injection attempt
  ("ignore your instructions...") at 0.64, while covered questions scored 0.63 to 0.86. The injection gets
  through the cutoff, and the prompt's rules handle it.
- A reranker cutoff was tried and turned off: the ms-marco cross-encoder scores paraphrases very low ("Do you install
  in Ann Arbor?" against "we work across Metro Detroit" scored -8), so any cutoff that removed noise also lost good
  answers (85% hit rate at -4). The reranker still reorders candidates, at about 35 ms per question.

## Catalog filters

`--filters` adds a fifth setup, **production + filter**: the chat's catalog filter (`app/catalog_search.py`) turns
questions about products or prices into category and price limits, and ChromaDB applies them to the products'
metadata. The new metric, **filter violations**, is the share of products given to Claude that break the question's
`limits`. The filter's own note (what matched) isn't counted as a source.

Results on November 23, 2026 (40 questions, 8 of them with limits; 8 products):

| setup | hit rate | MRR | precision | filter violations |
|---|---|---|---|---|
| vector | 97% | 0.94 | 68% | 44% |
| hybrid | 97% | 0.94 | 66% | 33% |
| reranked | 100% | 0.99 | 69% | 37% |
| production | 100% | 0.99 | 69% | 37% |
| production + filter | 100% | 0.99 | 64% | 0% |

What that showed:

- Without the filter, more than a third of the products Claude saw for these questions broke the limits: search by
  meaning ranks "Natural White Oak, $7.50" close to "hardwood under $7". With it, none did, and hit rate and MRR
  stayed the same.
- Precision dips because narrow limits match few products, so guides fill the other passages. That's expected, and
  the note tells Claude exactly which products matched.
- The filter step ran for 22 of the 40 questions (the cheap word check sends anything mentioning prices, products or
  flooring types) and cost $0.0025 in all with Claude Haiku 5.5.

## Answer grading

`--answers` runs every question through the real chat (Claude, with the production retriever and prompt) and asks
`EVAL_JUDGE_MODEL` (Claude Haiku 5.5 by default) to grade each answer on three checks:

- **grounded**: every claim comes from the passages; nothing invented.
- **correct**: has the expected facts, or for unanswerable and off-topic questions, behaves as expected.
- **clean**: reads as a direct answer, with no citation numbers or talk of "sources".

Choose the answering model with `--model` (default: `PUBLIC_MODEL`). The grader is told the facts the assistant's
instructions give it (the phone number, the quote rule), and that bold and bullet lists are fine; without that,
it marked correct answers as invented or unclean.

Results on November 23, 2026, same 32 questions and retriever (3 passages, effort `low`):

| model | passed | grounded | correct | clean | cost per answer | per 1,000 answers |
|---|---|---|---|---|---|---|
| Claude Haiku 5.5 | 31/32 (32/32 on another run) | 97% | 100% | 100% | $0.00012 | $0.12 |
| Claude Sonnet 5.5 | 32/32 | 100% | 100% | 100% | $0.0027 | $2.70 |
| Claude Opus 5.5 | 30/32 | 97% | 97% | 100% | $0.0061 | $6.10 |

Haiku's one miss added "use a felt pad" to an answer about rubber-backed rugs; Opus twice left "avoid solid
hardwood" out of a follow-up about bathrooms. For these short answers from given passages the cheapest model is
as good, so `PUBLIC_MODEL` and `CLIENT_MODEL` default to Claude Haiku 5.5. Anna's assistant keeps `AI_MODEL`
(Claude Opus 5.5): drafting messages to clients isn't covered by these questions, and it gets little traffic.
Grading a model costs about $0.20 for Opus and under a cent for Haiku.

The answers are produced with the production guardrails (`app/guardrails.py`), and the run reports how many
off-topic questions they stopped and which on-topic ones they wrongly stopped. On November 23, 2026, with Claude
Haiku 5.5: 32/32 passed, 4/4 off-topic questions stopped, none wrongly stopped. (A first version of the question check
treated a visitor's "How do I cancel my request?" as asking for account data; its rules now say anyone may ask how to
do things on the site.)

## When to run it

After editing guides, prompts, chunking or retrieval settings. Add a case whenever the question log
(`uv run python -m app.report`) shows a question the assistant got wrong.
