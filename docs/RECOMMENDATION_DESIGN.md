# Recommendation Engine — Design

Status: **design only. No recommendation code exists yet.** This document fixes the approach, the honest limits, and how we will measure it, so that the build (after the reader and dashboard) is not improvised.

Scope: Module F of the project specification: *what to read next, what to revisit, which concepts need attention, which skills need practice, which books fit a career, which projects would reinforce knowledge.*

## 1. Rules that never bend

1. **Recommend only what exists.** Every suggestion points to a real row in your library (a book, chapter, concept, skill or project). Nothing is invented.
2. **Explainable.** Each suggestion shows why: the measured signals behind it, separated from any wording the app adds.
3. **You stay in control.** Every suggestion can be accepted, dismissed or postponed. Feedback changes future suggestions.
4. **Not repetitive.** A dismissed or postponed item does not come back until its snooze ends; the list itself is diversified.
5. **Honest about data.** If there is too little data for the learned part, the app says so and falls back to simple, clearly labelled rules. It never presents a guess as a prediction.
6. **Private.** Everything is computed locally. No text leaves the machine.

## 2. What data exists, and when

| Signal | Source | Available from | Notes |
|--------|--------|----------------|-------|
| Reading status (history) | `status_events` | Now | Written since step 1c |
| Rating (1–5), review | `books` | Now | Explicit and strongest signal |
| Category, difficulty, description | `books` | Now | Sparse unless you fill them in |
| Reading sessions, pages read | `reading_sessions` | Step 1d | Active time only |
| Your notes and concept notes | notes tables | Phase 2 | |
| Book text, chapter titles | PDF extraction | Phase 3 | Biggest quality jump |
| Career skills and your skill status | careers tables | Phase 4 | Enables goal-based and gap-based picks |
| Accept / dismiss / postpone | `recommendations` | From first release | Learned from |

## 3. ML concepts used, and exactly where

| Concept | Where it is used | Why it fits here |
|---------|------------------|------------------|
| **Content-based filtering** | Rank unread books by similarity to books you liked | One user means no crowd to learn from, so collaborative filtering is not applicable |
| **Vector representation (TF-IDF, later embeddings)** | Turn each book into a vector from its text | Cheap, runs on CPU in milliseconds; the same interface later accepts multilingual-e5 embeddings |
| **Cosine similarity** | Compare a book vector with your taste vector | Standard, length-independent |
| **Rocchio relevance feedback** | Build the taste vector: `profile = mean(liked) − γ·mean(disliked)`, weighted by rating | Simple, transparent, works with a handful of examples |
| **Cold-start handling** | Below the data threshold, use rules | Avoids fake confidence |
| **Maximal Marginal Relevance (MMR)** | Re-rank so results are relevant *and* different from each other | Directly addresses "do not become repetitive" |
| **Multi-armed bandit (Thompson sampling)** | Decide how much to explore different topics | Learns from accept/dismiss without a large dataset |
| **Knowledge-based reasoning (not ML)** | Prerequisites, readiness, skill gaps | Deterministic rules from your own skill statuses; labelled as rules |
| **Logistic regression (later, gated)** | Learn feature weights from feedback | Only after enough feedback (see section 8); never before |

## 4. How a "read next" score is built

For every candidate book `b` that is not Completed:

```
score(b) = w_taste · sim(b, taste_profile)
         + w_goal  · sim(b, goal_vector)        # from selected careers/skills (Phase 4; 0 before)
         + w_ready · readiness(b)               # difficulty fit, prerequisites you have studied
         + w_explore · thompson_sample(topic(b))
         − w_repeat · recent_exposure(b)
```

- Starting weights are fixed and written in code with comments (for example 0.5 / 0.2 / 0.2 / 0.1 / penalty). They are **not** tuned on made-up data; they change only when evaluation shows a reason, and the change is logged.
- Each component is stored with the recommendation (`components` JSON), so the UI can show "similar to your 5-star books: 62%, matches your AI Engineer goal: 21%, …".
- The top `k` are chosen with MMR: `argmax [ λ·score(b) − (1−λ)·max sim(b, already_chosen) ]`, with `λ ≈ 0.7`.

### Taste profile (Rocchio)

`profile = Σ w_i · v_i` over rated books, where `w_i = (rating − 3) / 2` (so 5★ pulls toward, 1★ pushes away, 3★ is neutral), plus a smaller positive weight for Completed and a negative weight for dismissed suggestions. Vectors are L2-normalised.

### Exploration (Thompson sampling)

Each topic/category is an arm with a Beta(1 + accepts, 1 + dismisses) belief. A sample from that belief nudges the score, so uncertain topics get tried occasionally and topics you consistently dismiss fade. Postponing does not update the belief.

## 5. Text representation

- **Now (metadata only):** title, authors, category, description. Honest expectation: weak, because these are short.
- **After Phase 3:** add chapter titles and sampled page text from the PDF, then switch to embeddings behind the same `Representation` interface.
- TF-IDF details: lower-casing, Unicode-aware tokenisation, stop-word removal, sublinear term frequency, L2 normalisation. Implemented with numpy only (no scikit-learn), so memory stays tiny. With ~19 books the IDF is noisy; this is a known limitation and one reason embeddings replace it later.
- Representations are versioned and cached; adding a book recomputes only what changed.
- Bengali text needs its own tokenisation check before any claim of support.

## 6. Explanations that are actually true

For a suggestion, show:
1. **Driver books:** the 1–2 books you liked that are most similar to it.
2. **Shared terms:** the terms with the largest `profile_weight × book_weight`.
3. **Other components:** goal match, readiness, and whether it came from exploration.

Automated test: every shown term must really occur in the suggested book's text and in a driver book's text. The label "similar" is a measured cosine value, not a claim of cause.

## 7. Data model (proposed)

- `recommendations`: id, kind (`read_next`, `revisit`, later `concept`, `skill_practice`, `project`), target type and id, model_version, score, components (JSON), created_at, state (`new`, `accepted`, `dismissed`, `postponed`), state_at, snooze_until.
- `recommendation_events`: event_id (unique, prevents duplicates), recommendation_id, action, occurred_at. Also feeds Analytics.
- `representations`: book_id, version, vector blob, built_at.
- Accepting a "read next" suggestion sets the book to Currently reading only if you confirm; it never marks anything Completed.

## 8. Cold start and data thresholds

| Situation | Behaviour |
|-----------|-----------|
| Fewer than 3 rated or finished books | No learned ranking. Show rule-based order (difficulty, prerequisites, your chosen career), labelled "rule-based, not learned" |
| 3–9 rated/finished | Taste profile on, exploration weight raised, labelled "early estimate" |
| 10 or more accept/dismiss events | Enable the regression step; compare against the fixed-weight version before keeping it |

## 9. How we will evaluate it (and what we will not claim)

**Offline, on your own data:**
- **Leave-one-out:** for each book you rated 4–5, hide it, rebuild the profile, rank all other books, and record the held-out book's rank. Metrics: Recall@3, Mean Reciprocal Rank.
- **Baselines:** random order, same-category-first, alphabetical. The engine must beat random and category-first, or it is not worth keeping.
- **Uncertainty:** report bootstrap confidence intervals. With roughly 19 books this evidence is **anecdotal, not statistical proof**, and the report says so.
- **Diversity:** average pairwise similarity inside each list (lower is more varied).
- **Repetition:** share of suggestions repeated within the snooze window (must be 0).

**Behavioural tests (automated):** never recommend a non-existent item; never recommend a Completed book as "read next"; same inputs give the same list (fixed random seed in tests); no learned claim below the threshold; dismissed items stay hidden until snooze ends; explanation terms are real.

**Online, over time:** accept rate, dismiss rate and time-to-accept, shown on the Analytics page as measured statistics, kept separate from any AI interpretation.

**Performance:** target under 50 ms per list and under 20 MB extra memory at this scale; measured, not assumed.

**Not claimed:** accuracy for people other than you, any "mastery" prediction, or that suggestions are the best possible. They are transparent, adjustable suggestions.

## 10. Milestones

| Step | Delivers | Needs |
|------|----------|-------|
| R0 | Rule-based "read next", metadata TF-IDF, explanations, accept/dismiss/postpone, tests | After 1e (dashboard) |
| R1 | Rocchio profile, MMR, bandit exploration, leave-one-out report | Some ratings from you |
| R2 | PDF text and embeddings behind the same interface | Phase 3 |
| R3 | Goal and skill-gap recommendations, prerequisite ordering, "revisit" picks | Phase 4 |
| R4 | Concept and project suggestions, feedback-trained weights if the data justifies it | Phases 5–6 |

## 11. Decisions for you

1. Is **rating minus 3** an acceptable meaning of your stars (1★ means "pushes away")?
2. Default **snooze** for a postponed suggestion: 7 days?
3. Should long active reading time count as a mild positive signal? (Proposed: no. Only your rating and status count, because time alone is ambiguous.)
