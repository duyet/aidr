# Unit 2 replay: paper trend score

Read-only replay of worker/papers/trend.ts over the remote D1 catalog: 4041 papers listed in the last 104 days, 340 paper-story links, 4 paper-model links. Fetched 2026-12-14T06:39:33.483Z. Latest listing day 2026-12-14. Nothing was written to D1.

Bias, stated up front. Upvotes are final values, not the values on the sample day, so old days see engagement their papers had not yet earned. The catalog keeps no history of trending rank, so the rank is used on the latest day only. The catalog holds no stars, X likes or PwC methods yet: the absent tables leave them out, and the assumed tables fill them with made-up values (stars = 6 x upvotes for every paper, an X thread with 300 to 2,700 likes for 2 papers in 10, one or two new techniques for 5 in 10, picked by a hash of the paper id). The assumed values follow the coverage in SOURCE-PROBE.md (a repo for most papers, an author thread for 2 of 10, methods for 10 of 10) and are not measured.

## Weights

DESIGN.md section 7 weights, with one change and one addition:

- Half-life 3 days became 7 days. With 3 days, a paper 10x as used but a week old scored 1.66 against 3.45 for a day-old one (table below): a 10x count gains only ln 10 = 2.3 in each log term, and a 3-day half-life cuts a week-old paper to 20%. At 7 days it keeps 50%, and the 10x paper wins. The 14-day cut-off stays, so a fortnight-old paper keeps 25%, then drops off the list.
- Added newTechniqueCount, weight 0.8, capped at 3. The goal asks for a rank linked to new techniques, and section 7 only gave models a term. It is optional and absent today. Its weight is lower than a model's 1.2 because PwC lists methods for every paper, so it is a weaker signal.

## Sanity checks

Each row scores two hand-made papers, A against B, under the final weights and under the first-guess weights.

| Case | A final | B final | Final | A design | B design | Design |
| --- | --- | --- | --- | --- | --- | --- |
| A model released this week and linked beats an equally upvoted paper with no links | 6.45 | 5.56 | pass | 4.34 | 3.74 | pass |
| A new technique linked beats an equally upvoted paper with no links | 6.16 | 5.56 | pass | 4.14 | 3.74 | pass |
| Day-old hype (40 upvotes, 100 stars, 300 likes) loses to a week-old paper 10x as used | 4.50 | 4.79 | pass | 3.45 | 1.66 | FAIL |
| Intended: the same day-old paper at Hugging Face trending rank 1 does outrank it, the rank is a live signal | 6.14 | 4.79 | pass | 4.71 | 1.66 | pass |

First-guess weights fail: Day-old hype (40 upvotes, 100 stars, 300 likes) loses to a week-old paper 10x as used. Final weights fail: none.

## Top 10 on 7 sample days

Score is the sum of the terms before decay times the Decay column. Why is the two largest terms, as the page would show them.

### 2026-12-14 (latest day), 618 papers in the 14-day window

Top 10 shares 7 papers with the first-guess 3-day half-life and 7 with the assumed-inputs ranking below.

Inputs absent (stars, X likes, techniques not stored):

| # | Paper | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay | Score | Why |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Lento 1.0: Unlocking Real-time Generalist Robot-Use Agents via Minimal (2612.18627) | 1.0 | 43 | 1 | 0 | - | - | - | - | 0.91 | upv 3.78 + story 2.71 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.88** | 43 upvotes, 1 stories |
| 2 | Vidu S3: Real-Time Interaction, Editing, and Code-Driven Gaming (2612.05429) | 7.0 | 209 | 1 | 1 | - | - | - | 3 | 0.50 | upv 5.35 + story 2.90 + model 1.20 + stars 0.00 + x 0.00 + tech 0.00 + rank 1.86 | **5.65** | 209 upvotes, 1 stories |
| 3 | 3D Coding: Foundations, Representations, Methods, Benchmarks, and Appl (2612.17181) | 4.0 | 138 | 1 | 0 | - | - | - | 25 | 0.67 | upv 4.93 + story 2.64 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.34 | **5.33** | 138 upvotes, 1 stories |
| 4 | Benchmarking and Improving Robot Policies under Timing Shifts of Uncon (2612.17541) | 1.0 | 26 | 1 | 0 | - | - | - | - | 0.91 | upv 3.30 + story 2.51 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.26** | 26 upvotes, 1 stories |
| 5 | StreamJIT: Duplex inference for Timely Proactive Video Interaction (2612.15490) | 1.0 | 20 | 1 | 0 | - | - | - | - | 0.91 | upv 3.04 + story 2.43 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.95** | 20 upvotes, 1 stories |
| 6 | PyRUA-Coder 1.0: Towards a Real-Time Open-World Robot-Use Agent (2612.17172) | 4.0 | 98 | 1 | 0 | - | - | - | - | 0.67 | upv 4.60 + story 2.75 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.94** | 98 upvotes, 1 stories |
| 7 | Object Anchor:Scaling Instance-Centric Generative Video Rendering (2612.14777) | 4.0 | 95 | 1 | 0 | - | - | - | - | 0.67 | upv 4.56 + story 2.64 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.85** | 95 upvotes, 1 stories |
| 8 | Understanding and Harnessing Latent Knowledge in Large Foundation Mode (2612.17246) | 4.0 | 90 | 1 | 0 | - | - | - | - | 0.67 | upv 4.51 + story 2.70 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.85** | 90 upvotes, 1 stories |
| 9 | Coding2Anything (2612.11844) | 5.0 | 194 | 1 | 0 | - | - | - | - | 0.61 | upv 5.27 + story 2.64 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.82** | 194 upvotes, 1 stories |
| 10 | WeMM-Embedding-Omni: Pushing the Embedding Frontier Across Modalities, (2612.15097) | 5.0 | 63 | 1 | 0 | - | - | - | 26 | 0.61 | upv 4.16 + story 2.90 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.28 | **4.47** | 63 upvotes, 1 stories |

Inputs assumed (see Bias):

| # | Paper | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay | Score | Why |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Lento 1.0: Unlocking Real-time Generalist Robot-Use Agents via Minimal (2612.18627) | 1.0 | 43 | 1 | 0 | 258 | 0 | 1 | - | 0.91 | upv 3.78 + story 2.71 + model 0.00 + stars 1.09 + x 0.00 + tech 0.80 + rank 0.00 | **7.59** | 43 upvotes, 1 stories |
| 2 | Into the Continuum: Efficient Semi-Continuous Diffusion LLMs (2612.16310) | 4.0 | 23 | 1 | 0 | 138 | 2700 | 2 | 100 | 0.67 | upv 3.18 + story 2.71 + model 0.00 + stars 0.79 + x 2.67 + tech 1.60 + rank 0.00 | **7.37** | 23 upvotes, 1 stories |
| 3 | WeMM-Embedding-Omni: Pushing the Embedding Frontier Across Modalities, (2612.15097) | 5.0 | 63 | 1 | 0 | 378 | 1900 | 1 | 26 | 0.61 | upv 4.16 + story 2.90 + model 0.00 + stars 1.29 + x 2.40 + tech 0.80 + rank 0.28 | **7.20** | 63 upvotes, 1 stories |
| 4 | Vidu S3: Real-Time Interaction, Editing, and Code-Driven Gaming (2612.05429) | 7.0 | 209 | 1 | 1 | 1254 | 0 | 0 | 3 | 0.50 | upv 5.35 + story 2.90 + model 1.20 + stars 1.96 + x 0.00 + tech 0.00 + rank 1.86 | **6.63** | 209 upvotes, 1 stories |
| 5 | 3D Coding: Foundations, Representations, Methods, Benchmarks, and Appl (2612.17181) | 4.0 | 138 | 1 | 0 | 828 | 0 | 0 | 25 | 0.67 | upv 4.93 + story 2.64 + model 0.00 + stars 1.72 + x 0.00 + tech 0.00 + rank 0.34 | **6.49** | 138 upvotes, 1 stories |
| 6 | 4K4World: Photorealistic Feed-Forward 3D Gaussian Splatting at 4K Reso (2612.01299) | 4.0 | 21 | 1 | 0 | 126 | 1500 | 1 | - | 0.67 | upv 3.09 + story 2.72 + model 0.00 + stars 0.76 + x 2.22 + tech 0.80 + rank 0.00 | **6.45** | 21 upvotes, 1 stories |
| 7 | Code as Pixels: Language Model Programs for Better Image Diffusion (2612.17346) | 4.0 | 41 | 0 | 0 | 246 | 2700 | 1 | 14 | 0.67 | upv 3.74 + story 0.00 + model 0.00 + stars 1.07 + x 2.67 + tech 0.80 + rank 1.10 | **6.31** | 41 upvotes, 2700 x_likes |
| 8 | Benchmarking and Improving Robot Policies under Timing Shifts of Uncon (2612.17541) | 1.0 | 26 | 1 | 0 | 156 | 0 | 0 | - | 0.91 | upv 3.30 + story 2.51 + model 0.00 + stars 0.85 + x 0.00 + tech 0.00 + rank 0.00 | **6.03** | 26 upvotes, 1 stories |
| 9 | Coding2Anything (2612.11844) | 5.0 | 194 | 1 | 0 | 1164 | 0 | 0 | - | 0.61 | upv 5.27 + story 2.64 + model 0.00 + stars 1.91 + x 0.00 + tech 0.00 + rank 0.00 | **5.99** | 194 upvotes, 1 stories |
| 10 | PyRUA-Coder 1.0: Towards a Real-Time Open-World Robot-Use Agent (2612.17172) | 4.0 | 98 | 1 | 0 | 588 | 0 | 0 | - | 0.67 | upv 4.60 + story 2.75 + model 0.00 + stars 1.53 + x 0.00 + tech 0.00 + rank 0.00 | **5.97** | 98 upvotes, 1 stories |

### 2026-12-11 (3 days earlier), 663 papers in the 14-day window

Top 10 shares 8 papers with the first-guess 3-day half-life and 8 with the assumed-inputs ranking below.

Inputs absent (stars, X likes, techniques not stored):

| # | Paper | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay | Score | Why |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 3D Coding: Foundations, Representations, Methods, Benchmarks, and Appl (2612.17181) | 1.0 | 138 | 1 | 0 | - | - | - | - | 0.91 | upv 4.93 + story 2.64 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.86** | 138 upvotes, 1 stories |
| 2 | PyRUA-Coder 1.0: Towards a Real-Time Open-World Robot-Use Agent (2612.17172) | 1.0 | 98 | 1 | 0 | - | - | - | - | 0.91 | upv 4.60 + story 2.75 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.65** | 98 upvotes, 1 stories |
| 3 | Object Anchor:Scaling Instance-Centric Generative Video Rendering (2612.14777) | 1.0 | 95 | 1 | 0 | - | - | - | - | 0.91 | upv 4.56 + story 2.64 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.53** | 95 upvotes, 1 stories |
| 4 | Understanding and Harnessing Latent Knowledge in Large Foundation Mode (2612.17246) | 1.0 | 90 | 1 | 0 | - | - | - | - | 0.91 | upv 4.51 + story 2.70 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.53** | 90 upvotes, 1 stories |
| 5 | Coding2Anything (2612.11844) | 2.0 | 194 | 1 | 0 | - | - | - | - | 0.82 | upv 5.27 + story 2.64 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.49** | 194 upvotes, 1 stories |
| 6 | Vidu S3: Real-Time Interaction, Editing, and Code-Driven Gaming (2612.05429) | 4.0 | 209 | 1 | 1 | - | - | - | - | 0.67 | upv 5.35 + story 2.90 + model 1.20 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.36** | 209 upvotes, 1 stories |
| 7 | CausalViT: A Native Causal Vision Encoder at Million-Token Scale (2612.11463) | 2.0 | 76 | 1 | 0 | - | - | - | - | 0.82 | upv 4.34 + story 2.90 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.95** | 76 upvotes, 1 stories |
| 8 | WeMM-Embedding-Omni: Pushing the Embedding Frontier Across Modalities, (2612.15097) | 2.0 | 63 | 1 | 0 | - | - | - | - | 0.82 | upv 4.16 + story 2.90 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.79** | 63 upvotes, 1 stories |
| 9 | OpticsLab: Can LLM Agents Run Laboratory Experiments? (2612.13082) | 2.0 | 48 | 1 | 0 | - | - | - | - | 0.82 | upv 3.89 + story 2.62 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.34** | 48 upvotes, 1 stories |
| 10 | Into the Continuum: Efficient Semi-Continuous Diffusion LLMs (2612.16310) | 1.0 | 23 | 1 | 0 | - | - | - | - | 0.91 | upv 3.18 + story 2.71 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.33** | 23 upvotes, 1 stories |

Inputs assumed (see Bias):

| # | Paper | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay | Score | Why |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Into the Continuum: Efficient Semi-Continuous Diffusion LLMs (2612.16310) | 1.0 | 23 | 1 | 0 | 138 | 2700 | 2 | - | 0.91 | upv 3.18 + story 2.71 + model 0.00 + stars 0.79 + x 2.67 + tech 1.60 + rank 0.00 | **9.91** | 23 upvotes, 1 stories |
| 2 | WeMM-Embedding-Omni: Pushing the Embedding Frontier Across Modalities, (2612.15097) | 2.0 | 63 | 1 | 0 | 378 | 1900 | 1 | - | 0.82 | upv 4.16 + story 2.90 + model 0.00 + stars 1.29 + x 2.40 + tech 0.80 + rank 0.00 | **9.47** | 63 upvotes, 1 stories |
| 3 | 4K4World: Photorealistic Feed-Forward 3D Gaussian Splatting at 4K Reso (2612.01299) | 1.0 | 21 | 1 | 0 | 126 | 1500 | 1 | - | 0.91 | upv 3.09 + story 2.72 + model 0.00 + stars 0.76 + x 2.22 + tech 0.80 + rank 0.00 | **8.68** | 21 upvotes, 1 stories |
| 4 | 3D Coding: Foundations, Representations, Methods, Benchmarks, and Appl (2612.17181) | 1.0 | 138 | 1 | 0 | 828 | 0 | 0 | - | 0.91 | upv 4.93 + story 2.64 + model 0.00 + stars 1.72 + x 0.00 + tech 0.00 + rank 0.00 | **8.42** | 138 upvotes, 1 stories |
| 5 | Coding2Anything (2612.11844) | 2.0 | 194 | 1 | 0 | 1164 | 0 | 0 | - | 0.82 | upv 5.27 + story 2.64 + model 0.00 + stars 1.91 + x 0.00 + tech 0.00 + rank 0.00 | **8.06** | 194 upvotes, 1 stories |
| 6 | PyRUA-Coder 1.0: Towards a Real-Time Open-World Robot-Use Agent (2612.17172) | 1.0 | 98 | 1 | 0 | 588 | 0 | 0 | - | 0.91 | upv 4.60 + story 2.75 + model 0.00 + stars 1.53 + x 0.00 + tech 0.00 + rank 0.00 | **8.03** | 98 upvotes, 1 stories |
| 7 | Object Anchor:Scaling Instance-Centric Generative Video Rendering (2612.14777) | 1.0 | 95 | 1 | 0 | 570 | 0 | 0 | - | 0.91 | upv 4.56 + story 2.64 + model 0.00 + stars 1.51 + x 0.00 + tech 0.00 + rank 0.00 | **7.90** | 95 upvotes, 1 stories |
| 8 | Understanding and Harnessing Latent Knowledge in Large Foundation Mode (2612.17246) | 1.0 | 90 | 1 | 0 | 540 | 0 | 0 | - | 0.91 | upv 4.51 + story 2.70 + model 0.00 + stars 1.48 + x 0.00 + tech 0.00 + rank 0.00 | **7.87** | 90 upvotes, 1 stories |
| 9 | Rethinking Search Agents Beyond Weights: Harness Evolution via Recursi (2612.15230) | 1.0 | 37 | 0 | 0 | 222 | 1900 | 2 | - | 0.91 | upv 3.64 + story 0.00 + model 0.00 + stars 1.02 + x 2.40 + tech 1.60 + rank 0.00 | **7.83** | 37 upvotes, 1900 x_likes |
| 10 | CausalViT: A Native Causal Vision Encoder at Million-Token Scale (2612.11463) | 2.0 | 76 | 1 | 0 | 456 | 0 | 1 | - | 0.82 | upv 4.34 + story 2.90 + model 0.00 + stars 1.39 + x 0.00 + tech 0.80 + rank 0.00 | **7.74** | 76 upvotes, 1 stories |

### 2026-12-07 (7 days earlier), 644 papers in the 14-day window

Top 10 shares 9 papers with the first-guess 3-day half-life and 8 with the assumed-inputs ranking below.

Inputs absent (stars, X likes, techniques not stored):

| # | Paper | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay | Score | Why |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | ORGWorld: Benchmarking AI Agents as Collaborative Coworkers in Realist (2612.04464) | 1.0 | 81 | 1 | 0 | - | - | - | - | 0.91 | upv 4.41 + story 2.64 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.38** | 81 upvotes, 1 stories |
| 2 | MiniMax Sparse Attention 2: Hardware-Efficient Long-Context Modeling a (2612.07395) | 1.0 | 59 | 1 | 0 | - | - | - | - | 0.91 | upv 4.09 + story 2.79 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.24** | 59 upvotes, 1 stories |
| 3 | CodeV: Taming Video Generation via Agentic Coding (2612.07890) | 1.0 | 42 | 1 | 0 | - | - | - | - | 0.91 | upv 3.76 + story 2.79 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.94** | 42 upvotes, 1 stories |
| 4 | PokéWorld: Training Video World Models for an Hours-Long Role-Playing  (2612.07628) | 1.0 | 37 | 1 | 0 | - | - | - | - | 0.91 | upv 3.64 + story 2.56 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.62** | 37 upvotes, 1 stories |
| 5 | Inverse VFX: Recovering Executable Effect Trees from Text and Video (2612.03822) | 1.0 | 28 | 1 | 0 | - | - | - | - | 0.91 | upv 3.37 + story 2.62 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.42** | 28 upvotes, 1 stories |
| 6 | Time to Ground: Can GUI Grounding Match Human Efficiency? (2611.41659) | 4.0 | 134 | 1 | 0 | - | - | - | - | 0.67 | upv 4.91 + story 2.67 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.10** | 134 upvotes, 1 stories |
| 7 | CoRe: Jointly Learning Contextual Representations for Understanding an (2611.31397) | 1.0 | 15 | 1 | 0 | - | - | - | - | 0.91 | upv 2.77 + story 2.83 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.08** | 1 stories, 15 upvotes |
| 8 | Seoul World Model 2: Agentic Simulation of a Real City from Ground to  (2612.05086) | 4.0 | 121 | 1 | 0 | - | - | - | - | 0.67 | upv 4.80 + story 2.66 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.02** | 121 upvotes, 1 stories |
| 9 | Agentic Geometric Perception (2612.06322) | 4.0 | 95 | 1 | 0 | - | - | - | - | 0.67 | upv 4.56 + story 2.65 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.85** | 95 upvotes, 1 stories |
| 10 | EmbodiVerse: Benchmarking General Physical Intelligence for Open-World (2612.04362) | 5.0 | 126 | 1 | 0 | - | - | - | - | 0.61 | upv 4.84 + story 2.84 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.68** | 126 upvotes, 1 stories |

Inputs assumed (see Bias):

| # | Paper | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay | Score | Why |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | MiniMax Sparse Attention 2: Hardware-Efficient Long-Context Modeling a (2612.07395) | 1.0 | 59 | 1 | 0 | 354 | 0 | 1 | - | 0.91 | upv 4.09 + story 2.79 + model 0.00 + stars 1.25 + x 0.00 + tech 0.80 + rank 0.00 | **8.10** | 59 upvotes, 1 stories |
| 2 | PokéWorld: Training Video World Models for an Hours-Long Role-Playing  (2612.07628) | 1.0 | 37 | 1 | 0 | 222 | 0 | 2 | - | 0.91 | upv 3.64 + story 2.56 + model 0.00 + stars 1.02 + x 0.00 + tech 1.60 + rank 0.00 | **7.98** | 37 upvotes, 1 stories |
| 3 | ORGWorld: Benchmarking AI Agents as Collaborative Coworkers in Realist (2612.04464) | 1.0 | 81 | 1 | 0 | 486 | 0 | 0 | - | 0.91 | upv 4.41 + story 2.64 + model 0.00 + stars 1.42 + x 0.00 + tech 0.00 + rank 0.00 | **7.67** | 81 upvotes, 1 stories |
| 4 | CodeV: Taming Video Generation via Agentic Coding (2612.07890) | 1.0 | 42 | 1 | 0 | 252 | 0 | 1 | - | 0.91 | upv 3.76 + story 2.79 + model 0.00 + stars 1.08 + x 0.00 + tech 0.80 + rank 0.00 | **7.64** | 42 upvotes, 1 stories |
| 5 | CoRe: Jointly Learning Contextual Representations for Understanding an (2611.31397) | 1.0 | 15 | 1 | 0 | 90 | 300 | 1 | - | 0.91 | upv 2.77 + story 2.83 + model 0.00 + stars 0.62 + x 1.11 + tech 0.80 + rank 0.00 | **7.37** | 1 stories, 15 upvotes |
| 6 | Beers: Unlocking Pixel-Space Generation in Pretrained Vision-Language  (2612.03216) | 5.0 | 111 | 1 | 0 | 666 | 1100 | 1 | - | 0.61 | upv 4.72 + story 2.64 + model 0.00 + stars 1.60 + x 1.99 + tech 0.80 + rank 0.00 | **7.16** | 111 upvotes, 1 stories |
| 7 | Inverse VFX: Recovering Executable Effect Trees from Text and Video (2612.03822) | 1.0 | 28 | 1 | 0 | 168 | 0 | 1 | - | 0.91 | upv 3.37 + story 2.62 + model 0.00 + stars 0.88 + x 0.00 + tech 0.80 + rank 0.00 | **6.94** | 28 upvotes, 1 stories |
| 8 | Freehand: The Bitter Lesson Comes to Agent Harnesses (2612.02442) | 6.0 | 120 | 1 | 0 | 720 | 2300 | 1 | - | 0.55 | upv 4.80 + story 2.79 + model 0.00 + stars 1.64 + x 2.54 + tech 0.80 + rank 0.00 | **6.94** | 120 upvotes, 1 stories |
| 9 | Time to Ground: Can GUI Grounding Match Human Efficiency? (2611.41659) | 4.0 | 134 | 1 | 0 | 804 | 0 | 1 | - | 0.67 | upv 4.91 + story 2.67 + model 0.00 + stars 1.70 + x 0.00 + tech 0.80 + rank 0.00 | **6.78** | 134 upvotes, 1 stories |
| 10 | Agentic Geometric Perception (2612.06322) | 4.0 | 95 | 1 | 0 | 570 | 0 | 1 | - | 0.67 | upv 4.56 + story 2.65 + model 0.00 + stars 1.51 + x 0.00 + tech 0.80 + rank 0.00 | **6.41** | 95 upvotes, 1 stories |

### 2026-11-30 (14 days earlier), 489 papers in the 14-day window

Top 10 shares 10 papers with the first-guess 3-day half-life and 9 with the assumed-inputs ranking below.

Inputs absent (stars, X likes, techniques not stored):

| # | Paper | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay | Score | Why |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | EponaX: Recipes for Training and Deploying World-Action Models in the  (2611.35081) | 1.0 | 118 | 1 | 0 | - | - | - | - | 0.91 | upv 4.78 + story 2.68 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.75** | 118 upvotes, 1 stories |
| 2 | BaseRSI: Recursive Self-Improvement of a Base Vision-Language Model vi (2611.24578) | 1.0 | 78 | 1 | 0 | - | - | - | - | 0.91 | upv 4.37 + story 2.67 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.37** | 78 upvotes, 1 stories |
| 3 | LongWM-Bench: Benchmarking Persistent and Navigable Worlds over Long-H (2611.36088) | 1.0 | 61 | 1 | 0 | - | - | - | - | 0.91 | upv 4.13 + story 2.57 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.06** | 61 upvotes, 1 stories |
| 4 | LightDecision-1: An Open-Vocabulary Probabilistic Multimodal Decision  (2611.37375) | 1.0 | 54 | 1 | 0 | - | - | - | - | 0.91 | upv 4.01 + story 2.65 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.03** | 54 upvotes, 1 stories |
| 5 | Maco-RL: Scaling Agent Capabilities with Mixed-Task Reinforcement Lear (2611.34703) | 1.0 | 44 | 1 | 0 | - | - | - | - | 0.91 | upv 3.81 + story 2.71 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.90** | 44 upvotes, 1 stories |
| 6 | MediaStormBench-CameraLog: Can Multimodal Models Identify a Camera's L (2611.32172) | 1.0 | 52 | 1 | 0 | - | - | - | - | 0.91 | upv 3.97 + story 2.37 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.75** | 52 upvotes, 1 stories |
| 7 | More Informed Teachers, Less Reliable Supervision: An Empirical Analys (2611.36826) | 1.0 | 33 | 1 | 0 | - | - | - | - | 0.91 | upv 3.53 + story 2.47 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.43** | 33 upvotes, 1 stories |
| 8 | SuperNav-1.5: Structured Spatial Memory For Agentic Navigation Systems (2611.29912) | 1.0 | 29 | 1 | 0 | - | - | - | - | 0.91 | upv 3.40 + story 2.50 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.35** | 29 upvotes, 1 stories |
| 9 | OS-Omni: Benchmarking Generalist Computer-Using Agents on Long-Horizon (2611.34232) | 4.0 | 128 | 1 | 0 | - | - | - | - | 0.67 | upv 4.86 + story 2.77 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.14** | 128 upvotes, 1 stories |
| 10 | Stable Gated DeltaNet-2: Understanding and Mitigating Recurrent State  (2611.34051) | 4.0 | 144 | 1 | 0 | - | - | - | - | 0.67 | upv 4.98 + story 2.59 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.09** | 144 upvotes, 1 stories |

Inputs assumed (see Bias):

| # | Paper | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay | Score | Why |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | SuperNav-1.5: Structured Spatial Memory For Agentic Navigation Systems (2611.29912) | 1.0 | 29 | 1 | 0 | 174 | 2700 | 1 | - | 0.91 | upv 3.40 + story 2.50 + model 0.00 + stars 0.90 + x 2.67 + tech 0.80 + rank 0.00 | **9.30** | 29 upvotes, 2700 x_likes |
| 2 | BaseRSI: Recursive Self-Improvement of a Base Vision-Language Model vi (2611.24578) | 1.0 | 78 | 1 | 0 | 468 | 0 | 1 | - | 0.91 | upv 4.37 + story 2.67 + model 0.00 + stars 1.40 + x 0.00 + tech 0.80 + rank 0.00 | **8.37** | 78 upvotes, 1 stories |
| 3 | MediaStormBench-CameraLog: Can Multimodal Models Identify a Camera's L (2611.32172) | 1.0 | 52 | 1 | 0 | 312 | 0 | 2 | - | 0.91 | upv 3.97 + story 2.37 + model 0.00 + stars 1.19 + x 0.00 + tech 1.60 + rank 0.00 | **8.27** | 52 upvotes, 1 stories |
| 4 | EponaX: Recipes for Training and Deploying World-Action Models in the  (2611.35081) | 1.0 | 118 | 1 | 0 | 708 | 0 | 0 | - | 0.91 | upv 4.78 + story 2.68 + model 0.00 + stars 1.63 + x 0.00 + tech 0.00 + rank 0.00 | **8.23** | 118 upvotes, 1 stories |
| 5 | LongWM-Bench: Benchmarking Persistent and Navigable Worlds over Long-H (2611.36088) | 1.0 | 61 | 1 | 0 | 366 | 0 | 1 | - | 0.91 | upv 4.13 + story 2.57 + model 0.00 + stars 1.27 + x 0.00 + tech 0.80 + rank 0.00 | **7.94** | 61 upvotes, 1 stories |
| 6 | Stable Gated DeltaNet-2: Understanding and Mitigating Recurrent State  (2611.34051) | 4.0 | 144 | 1 | 0 | 864 | 700 | 1 | - | 0.67 | upv 4.98 + story 2.59 + model 0.00 + stars 1.74 + x 1.66 + tech 0.80 + rank 0.00 | **7.92** | 144 upvotes, 1 stories |
| 7 | LightDecision-1: An Open-Vocabulary Probabilistic Multimodal Decision  (2611.37375) | 1.0 | 54 | 1 | 0 | 324 | 0 | 1 | - | 0.91 | upv 4.01 + story 2.65 + model 0.00 + stars 1.21 + x 0.00 + tech 0.80 + rank 0.00 | **7.85** | 54 upvotes, 1 stories |
| 8 | More Informed Teachers, Less Reliable Supervision: An Empirical Analys (2611.36826) | 1.0 | 33 | 1 | 0 | 198 | 0 | 1 | - | 0.91 | upv 3.53 + story 2.47 + model 0.00 + stars 0.96 + x 0.00 + tech 0.80 + rank 0.00 | **7.03** | 33 upvotes, 1 stories |
| 9 | KVAE-3.0: Extending Tokenizers Capabilities with Latent Alignment (2611.36545) | 1.0 | 36 | 0 | 0 | 216 | 1500 | 1 | - | 0.91 | upv 3.61 + story 0.00 + model 0.00 + stars 1.00 + x 2.22 + tech 0.80 + rank 0.00 | **6.91** | 36 upvotes, 1500 x_likes |
| 10 | Maco-RL: Scaling Agent Capabilities with Mixed-Task Reinforcement Lear (2611.34703) | 1.0 | 44 | 1 | 0 | 264 | 0 | 0 | - | 0.91 | upv 3.81 + story 2.71 + model 0.00 + stars 1.10 + x 0.00 + tech 0.00 + rank 0.00 | **6.90** | 44 upvotes, 1 stories |

### 2026-11-14 (30 days earlier), 371 papers in the 14-day window

Top 10 shares 9 papers with the first-guess 3-day half-life and 6 with the assumed-inputs ranking below.

Inputs absent (stars, X likes, techniques not stored):

| # | Paper | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay | Score | Why |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | SO-Arena: Benchmarking the Capability Spectrum and Reliability of Syst (2611.15777) | 2.0 | 66 | 1 | 0 | - | - | - | - | 0.82 | upv 4.20 + story 2.66 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.63** | 66 upvotes, 1 stories |
| 2 | BirdDreams: Joint Perspective and BEV Video Generation for a Plausible (2611.14815) | 2.0 | 57 | 1 | 0 | - | - | - | - | 0.82 | upv 4.06 + story 2.70 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.54** | 57 upvotes, 1 stories |
| 3 | Duo: A Reciprocal World Model for Full-Duplex Interaction (2611.15131) | 2.0 | 46 | 1 | 0 | - | - | - | - | 0.82 | upv 3.85 + story 2.78 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.44** | 46 upvotes, 1 stories |
| 4 | Scaling Mathematical Proof Supervision from Structured Textbooks (2610.40394) | 3.0 | 48 | 1 | 0 | - | - | - | - | 0.74 | upv 3.89 + story 2.75 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.93** | 48 upvotes, 1 stories |
| 5 | On the Design of Hyper-Connections: Simplification, Stability, and Sca (2611.05984) | 2.0 | 32 | 1 | 0 | - | - | - | - | 0.82 | upv 3.50 + story 2.51 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.93** | 32 upvotes, 1 stories |
| 6 | Incentivizing Self-Learning in Large Language Models via Reinforcement (2610.39671) | 3.0 | 35 | 1 | 0 | - | - | - | - | 0.74 | upv 3.58 + story 2.72 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.68** | 35 upvotes, 1 stories |
| 7 | SteerDistill: Quantizing LLM Agents via Closed-Loop Teacher Steering (2611.13410) | 3.0 | 37 | 1 | 0 | - | - | - | - | 0.74 | upv 3.64 + story 2.60 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.63** | 37 upvotes, 1 stories |
| 8 | Learning Heterogeneous Tactile Representation for General Dexterous Ma (2611.12806) | 5.0 | 107 | 1 | 0 | - | - | - | - | 0.61 | upv 4.68 + story 2.81 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.57** | 107 upvotes, 1 stories |
| 9 | Don't Just Trust Your Memory: Evidence-Linked Memory Reduces Memory-In (2611.14320) | 4.0 | 68 | 1 | 0 | - | - | - | - | 0.67 | upv 4.23 + story 2.53 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.55** | 68 upvotes, 1 stories |
| 10 | World In-Context Learning for Agentic Robot Manipulation (2611.12885) | 4.0 | 46 | 1 | 0 | - | - | - | - | 0.67 | upv 3.85 + story 2.67 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.39** | 46 upvotes, 1 stories |

Inputs assumed (see Bias):

| # | Paper | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay | Score | Why |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | SO-Arena: Benchmarking the Capability Spectrum and Reliability of Syst (2611.15777) | 2.0 | 66 | 1 | 0 | 396 | 0 | 0 | - | 0.82 | upv 4.20 + story 2.66 + model 0.00 + stars 1.31 + x 0.00 + tech 0.00 + rank 0.00 | **6.71** | 66 upvotes, 1 stories |
| 2 | BirdDreams: Joint Perspective and BEV Video Generation for a Plausible (2611.14815) | 2.0 | 57 | 1 | 0 | 342 | 0 | 0 | - | 0.82 | upv 4.06 + story 2.70 + model 0.00 + stars 1.24 + x 0.00 + tech 0.00 + rank 0.00 | **6.56** | 57 upvotes, 1 stories |
| 3 | Duo: A Reciprocal World Model for Full-Duplex Interaction (2611.15131) | 2.0 | 46 | 1 | 0 | 276 | 0 | 0 | - | 0.82 | upv 3.85 + story 2.78 + model 0.00 + stars 1.12 + x 0.00 + tech 0.00 + rank 0.00 | **6.37** | 46 upvotes, 1 stories |
| 4 | On the Design of Hyper-Connections: Simplification, Stability, and Sca (2611.05984) | 2.0 | 32 | 1 | 0 | 192 | 0 | 1 | - | 0.82 | upv 3.50 + story 2.51 + model 0.00 + stars 0.95 + x 0.00 + tech 0.80 + rank 0.00 | **6.36** | 32 upvotes, 1 stories |
| 5 | World In-Context Learning for Agentic Robot Manipulation (2611.12885) | 4.0 | 46 | 1 | 0 | 276 | 0 | 2 | - | 0.67 | upv 3.85 + story 2.67 + model 0.00 + stars 1.12 + x 0.00 + tech 1.60 + rank 0.00 | **6.22** | 46 upvotes, 1 stories |
| 6 | Read Less, Solve More: Token-Efficient Sparse Reading of External Cont (2608.22237) | 3.0 | 24 | 0 | 0 | 144 | 2700 | 2 | - | 0.74 | upv 3.22 + story 0.00 + model 0.00 + stars 0.81 + x 2.67 + tech 1.60 + rank 0.00 | **6.17** | 24 upvotes, 2700 x_likes |
| 7 | dNaViT: Discrete Codes are General-Purpose Visual Representations (2611.12426) | 4.0 | 36 | 1 | 0 | 216 | 0 | 2 | - | 0.67 | upv 3.61 + story 2.77 + model 0.00 + stars 1.00 + x 0.00 + tech 1.60 + rank 0.00 | **6.05** | 36 upvotes, 1 stories |
| 8 | Incentivizing Self-Learning in Large Language Models via Reinforcement (2610.39671) | 3.0 | 35 | 1 | 0 | 210 | 0 | 1 | - | 0.74 | upv 3.58 + story 2.72 + model 0.00 + stars 0.99 + x 0.00 + tech 0.80 + rank 0.00 | **6.01** | 35 upvotes, 1 stories |
| 9 | Open Vision Banana: A Fully Open Recipe for Generative Visual Percepti (2611.15844) | 2.0 | 42 | 0 | 0 | 252 | 700 | 1 | - | 0.82 | upv 3.76 + story 0.00 + model 0.00 + stars 1.08 + x 1.66 + tech 0.80 + rank 0.00 | **5.99** | 42 upvotes, 700 x_likes |
| 10 | Actor, Judge, or Teacher? Understanding Decision Models in Long-Horizo (2611.17167) | 2.0 | 40 | 0 | 0 | 240 | 700 | 1 | - | 0.82 | upv 3.71 + story 0.00 + model 0.00 + stars 1.05 + x 1.66 + tech 0.80 + rank 0.00 | **5.93** | 40 upvotes, 700 x_likes |

### 2026-10-15 (60 days earlier), 716 papers in the 14-day window

Top 10 shares 8 papers with the first-guess 3-day half-life and 5 with the assumed-inputs ranking below.

Inputs absent (stars, X likes, techniques not stored):

| # | Paper | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay | Score | Why |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Cortex: Consolidating Context into Parametric Memory (2610.20399) | 1.0 | 70 | 1 | 0 | - | - | - | - | 0.91 | upv 4.26 + story 2.86 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.45** | 70 upvotes, 1 stories |
| 2 | Any Time, Any Space: A World-State-Centric Framework for Agentic Video (2610.20571) | 1.0 | 59 | 1 | 0 | - | - | - | - | 0.91 | upv 4.09 + story 2.79 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.24** | 59 upvotes, 1 stories |
| 3 | Player-1: Learning to Play from Synthetic Experience (2610.20584) | 1.0 | 57 | 1 | 0 | - | - | - | - | 0.91 | upv 4.06 + story 2.72 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.14** | 57 upvotes, 1 stories |
| 4 | Jeva: System One Models from First Principles (2610.18773) | 2.0 | 129 | 1 | 0 | - | - | - | - | 0.82 | upv 4.87 + story 2.56 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.09** | 129 upvotes, 1 stories |
| 5 | Urbex: Agentic Spatial Grounding for City-Scale 3D Scenes (2610.18356) | 2.0 | 113 | 1 | 0 | - | - | - | - | 0.82 | upv 4.74 + story 2.67 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.08** | 113 upvotes, 1 stories |
| 6 | LensErase: A Foundation Model for Erase Anything (2610.18072) | 1.0 | 40 | 1 | 0 | - | - | - | - | 0.91 | upv 3.71 + story 2.94 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.02** | 40 upvotes, 1 stories |
| 7 | LatentLoop: Scaling Looped MoE Models with Asymmetric Compute Allocati (2610.19975) | 1.0 | 45 | 1 | 0 | - | - | - | - | 0.91 | upv 3.83 + story 2.64 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.86** | 45 upvotes, 1 stories |
| 8 | Beyond Domain-Routed Supervision: Cross-Teacher Guarding for Multi-Tea (2610.13521) | 1.0 | 52 | 1 | 0 | - | - | - | - | 0.91 | upv 3.97 + story 2.46 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.82** | 52 upvotes, 1 stories |
| 9 | Harness^2: Recursive Agent Harnessing for an Open World (2610.14224) | 2.0 | 82 | 1 | 0 | - | - | - | - | 0.82 | upv 4.42 + story 2.67 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.82** | 82 upvotes, 1 stories |
| 10 | Vela: User Behavior as Supervision Sparks LLM Intelligence (2610.14709) | 2.0 | 77 | 1 | 0 | - | - | - | - | 0.82 | upv 4.36 + story 2.66 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.75** | 77 upvotes, 1 stories |

Inputs assumed (see Bias):

| # | Paper | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay | Score | Why |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Cortex: Consolidating Context into Parametric Memory (2610.20399) | 1.0 | 70 | 1 | 0 | 420 | 2300 | 1 | - | 0.91 | upv 4.26 + story 2.86 + model 0.00 + stars 1.34 + x 2.54 + tech 0.80 + rank 0.00 | **10.69** | 70 upvotes, 1 stories |
| 2 | Doc2Harness: Benchmarking LLMs on Long-Horizon Harness Engineering of  (2610.20344) | 1.0 | 35 | 1 | 0 | 210 | 2700 | 2 | - | 0.91 | upv 3.58 + story 2.52 + model 0.00 + stars 0.99 + x 2.67 + tech 1.60 + rank 0.00 | **10.29** | 35 upvotes, 2700 x_likes |
| 3 | Harness^2: Recursive Agent Harnessing for an Open World (2610.14224) | 2.0 | 82 | 1 | 0 | 492 | 1900 | 2 | - | 0.82 | upv 4.42 + story 2.67 + model 0.00 + stars 1.43 + x 2.40 + tech 1.60 + rank 0.00 | **10.27** | 82 upvotes, 1 stories |
| 4 | Urbex: Agentic Spatial Grounding for City-Scale 3D Scenes (2610.18356) | 2.0 | 113 | 1 | 0 | 678 | 2700 | 1 | - | 0.82 | upv 4.74 + story 2.67 + model 0.00 + stars 1.61 + x 2.67 + tech 0.80 + rank 0.00 | **10.24** | 113 upvotes, 1 stories |
| 5 | RuleTrek: Benchmarking Agentic Rule Reasoning in Complex Scenarios (2610.19698) | 1.0 | 25 | 1 | 0 | 150 | 1900 | 1 | - | 0.91 | upv 3.26 + story 2.58 + model 0.00 + stars 0.83 + x 2.40 + tech 0.80 + rank 0.00 | **8.94** | 25 upvotes, 1 stories |
| 6 | Multi-Stream Attention Residuals (2610.13630) | 3.0 | 43 | 1 | 0 | 258 | 2300 | 2 | - | 0.74 | upv 3.78 + story 2.53 + model 0.00 + stars 1.09 + x 2.54 + tech 1.60 + rank 0.00 | **8.58** | 43 upvotes, 2300 x_likes |
| 7 | Jeva: System One Models from First Principles (2610.18773) | 2.0 | 129 | 1 | 0 | 774 | 0 | 1 | - | 0.82 | upv 4.87 + story 2.56 + model 0.00 + stars 1.68 + x 0.00 + tech 0.80 + rank 0.00 | **8.13** | 129 upvotes, 1 stories |
| 8 | Any Time, Any Space: A World-State-Centric Framework for Agentic Video (2610.20571) | 1.0 | 59 | 1 | 0 | 354 | 0 | 1 | - | 0.91 | upv 4.09 + story 2.79 + model 0.00 + stars 1.25 + x 0.00 + tech 0.80 + rank 0.00 | **8.10** | 59 upvotes, 1 stories |
| 9 | AgentSWE: Can Coding Agents Build the Agent You Actually Want? (2610.13361) | 3.0 | 49 | 1 | 0 | 294 | 1100 | 1 | - | 0.74 | upv 3.91 + story 2.71 + model 0.00 + stars 1.16 + x 1.99 + tech 0.80 + rank 0.00 | **7.85** | 49 upvotes, 1 stories |
| 10 | More Methods, Better Agents? A Reality Check on Self-Distillation in A (2610.19789) | 1.0 | 33 | 0 | 0 | 198 | 1900 | 2 | - | 0.91 | upv 3.53 + story 0.00 + model 0.00 + stars 0.96 + x 2.40 + tech 1.60 + rank 0.00 | **7.68** | 33 upvotes, 1900 x_likes |

### 2026-09-20 (85 days earlier), 105 papers in the 14-day window

Top 10 shares 7 papers with the first-guess 3-day half-life and 5 with the assumed-inputs ranking below.

Inputs absent (stars, X likes, techniques not stored):

| # | Paper | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay | Score | Why |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | DeepSeek-V4.1-Flash: Pushing the Limits of KV Cache Compression (2609.19969) | 3.0 | 214 | 0 | 0 | - | - | - | - | 0.74 | upv 5.37 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.99** | 214 upvotes |
| 2 | LimiX-2: A Contextual Mechanism Network Towards General Structured-Dat (2609.17488) | 4.0 | 160 | 0 | 0 | - | - | - | - | 0.67 | upv 5.08 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.42** | 160 upvotes |
| 3 | SoL-Pi: Recursively Scaling Auto-Research Loops for Efficient Agent Ha (2609.20519) | 3.0 | 89 | 0 | 0 | - | - | - | - | 0.74 | upv 4.50 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.34** | 89 upvotes |
| 4 | An Empirical Study of Harness Design for Coding Agents (2609.20804) | 3.0 | 60 | 0 | 0 | - | - | - | - | 0.74 | upv 4.11 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.05** | 60 upvotes |
| 5 | Atria Dawn: The Dawn of Agentic Superintelligence (2609.15818) | 6.0 | 243 | 0 | 0 | - | - | - | - | 0.55 | upv 5.50 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.03** | 243 upvotes |
| 6 | Vidu S2: Real-Time Interactive, Editable, and Spatial Video Generation (2609.11638) | 6.0 | 213 | 0 | 0 | - | - | - | - | 0.55 | upv 5.37 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **2.96** | 213 upvotes |
| 7 | When EOS Tokens Disagree: Understanding Length Inflation in On-Policy  (2609.20511) | 3.0 | 48 | 0 | 0 | - | - | - | - | 0.74 | upv 3.89 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **2.89** | 48 upvotes |
| 8 | ScienceIDE: Turning World's Scientific Codebase into Agent Learnable E (2609.19134) | 4.0 | 71 | 0 | 0 | - | - | - | - | 0.67 | upv 4.28 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **2.88** | 71 upvotes |
| 9 | StepAudio 3 Realtime Technical Report (2609.14005) | 5.0 | 107 | 0 | 0 | - | - | - | - | 0.61 | upv 4.68 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **2.85** | 107 upvotes |
| 10 | JEPA-Anything: Learning Predictive Models across Different Worlds (2609.20800) | 3.0 | 44 | 0 | 0 | - | - | - | - | 0.74 | upv 3.81 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **2.83** | 44 upvotes |

Inputs assumed (see Bias):

| # | Paper | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay | Score | Why |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Dream-RSI: Recursive Self-Improvement through Evolving Worlds (2609.14858) | 6.0 | 144 | 0 | 0 | 864 | 2700 | 1 | - | 0.55 | upv 4.98 + story 0.00 + model 0.00 + stars 1.74 + x 2.67 + tech 0.80 + rank 0.00 | **5.62** | 144 upvotes, 2700 x_likes |
| 2 | VC-Attention: Value Smoothing and Softmax Casting for Low-bit Attentio (2609.15810) | 4.0 | 25 | 0 | 0 | 150 | 2700 | 2 | - | 0.67 | upv 3.26 + story 0.00 + model 0.00 + stars 0.83 + x 2.67 + tech 1.60 + rank 0.00 | **5.62** | 25 upvotes, 2700 x_likes |
| 3 | DeepSeek-V4.1-Flash: Pushing the Limits of KV Cache Compression (2609.19969) | 3.0 | 214 | 0 | 0 | 1284 | 0 | 0 | - | 0.74 | upv 5.37 + story 0.00 + model 0.00 + stars 1.97 + x 0.00 + tech 0.00 + rank 0.00 | **5.45** | 214 upvotes, 1284 stars |
| 4 | ModularRSI: Modular and Generalizable Recursive Harness Self-Improveme (2609.14857) | 5.0 | 53 | 0 | 0 | 318 | 2300 | 1 | - | 0.61 | upv 3.99 + story 0.00 + model 0.00 + stars 1.20 + x 2.54 + tech 0.80 + rank 0.00 | **5.20** | 53 upvotes, 2300 x_likes |
| 5 | RiskChainBench: A Benchmark for Obfuscated Platform Message Restoratio (2609.16900) | 3.0 | 20 | 0 | 0 | 120 | 1900 | 1 | - | 0.74 | upv 3.04 + story 0.00 + model 0.00 + stars 0.73 + x 2.40 + tech 0.80 + rank 0.00 | **5.18** | 20 upvotes, 1900 x_likes |
| 6 | LimiX-2: A Contextual Mechanism Network Towards General Structured-Dat (2609.17488) | 4.0 | 160 | 0 | 0 | 960 | 0 | 1 | - | 0.67 | upv 5.08 + story 0.00 + model 0.00 + stars 1.80 + x 0.00 + tech 0.80 + rank 0.00 | **5.17** | 160 upvotes, 960 stars |
| 7 | SoL-Pi: Recursively Scaling Auto-Research Loops for Efficient Agent Ha (2609.20519) | 3.0 | 89 | 0 | 0 | 534 | 0 | 1 | - | 0.74 | upv 4.50 + story 0.00 + model 0.00 + stars 1.47 + x 0.00 + tech 0.80 + rank 0.00 | **5.03** | 89 upvotes, 534 stars |
| 8 | When EOS Tokens Disagree: Understanding Length Inflation in On-Policy  (2609.20511) | 3.0 | 48 | 0 | 0 | 288 | 0 | 2 | - | 0.74 | upv 3.89 + story 0.00 + model 0.00 + stars 1.15 + x 0.00 + tech 1.60 + rank 0.00 | **4.93** | 48 upvotes, 2 techniques |
| 9 | ScienceIDE: Turning World's Scientific Codebase into Agent Learnable E (2609.19134) | 4.0 | 71 | 0 | 0 | 426 | 0 | 2 | - | 0.67 | upv 4.28 + story 0.00 + model 0.00 + stars 1.35 + x 0.00 + tech 1.60 + rank 0.00 | **4.86** | 71 upvotes, 2 techniques |
| 10 | Don't Mask the Environment: Observation Supervision Changes How Agents (2609.20715) | 3.0 | 7 | 0 | 0 | 42 | 1900 | 2 | - | 0.74 | upv 2.08 + story 0.00 + model 0.00 + stars 0.37 + x 2.40 + tech 1.60 + rank 0.00 | **4.79** | 1900 x_likes, 7 upvotes |
