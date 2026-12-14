# Unit 2 replay: paper trend score

Status (2026-12-14, ecb98a80): IN FLIGHT. Replay of the unit 2 trend score (merged via feat/paper-trend-unit2); the paper-analyzer build continues on feat/paper-deck-unit1.

Read-only replay of worker/papers/trend.ts over the remote D1 catalog: 4041 papers listed in the last 104 days, 340 paper-story clusters (13 with news, blog or social coverage), 4 paper-model links. Fetched 2026-12-14T06:43:43.574Z. Latest listing day 2026-12-14. Nothing was written to D1.

Bias, stated up front. Upvotes are final values, not the values on the sample day, so old days see engagement their papers had not yet earned. The catalog keeps no history of trending rank, so the rank is used on the latest day only. The catalog holds no stars, X likes or PwC methods yet: the absent tables leave them out, and the assumed tables fill them with made-up values (stars = 6 x upvotes for every paper, an X thread with 300 to 2,700 likes for 2 papers in 10, one or two new techniques for 5 in 10, picked by a hash of the paper id). The assumed values follow the coverage in SOURCE-PROBE.md (a repo for most papers, an author thread for 2 of 10, methods for 10 of 10) and are not measured.

## Weights

DESIGN.md section 7 weights, with one change and one addition:

- Half-life 3 days became 7 days. With 3 days, a paper 10x as used but a week old scored 1.66 against 3.45 for a day-old one (table below): a 10x count gains only ln 10 = 2.3 in each log term, and a 3-day half-life cuts a week-old paper to 20%. At 7 days it keeps 50%, and the 10x paper wins. The 14-day cut-off stays, so a fortnight-old paper keeps 25%, then drops off the list.
- Added newTechniqueCount, weight 0.8, capped at 3. The goal asks for a rank linked to new techniques, and section 7 only gave models a term. It is optional and absent today. Its weight is lower than a model's 1.2 because PwC lists methods for every paper, so it is a weaker signal.

## Sanity checks

Each row scores two hand-made papers, A against B, under the final weights and under the first-guess weights.

| Case                                                                                                        | A final | B final | Final | A design | B design | Design |
| ----------------------------------------------------------------------------------------------------------- | ------- | ------- | ----- | -------- | -------- | ------ |
| A model released this week and linked beats an equally upvoted paper with no links                          | 6.45    | 5.56    | pass  | 4.34     | 3.74     | pass   |
| A new technique linked beats an equally upvoted paper with no links                                         | 6.16    | 5.56    | pass  | 4.14     | 3.74     | pass   |
| Day-old hype (40 upvotes, 100 stars, 300 likes) loses to a week-old paper 10x as used                       | 4.50    | 4.79    | pass  | 3.45     | 1.66     | FAIL   |
| Intended: the same day-old paper at Hugging Face trending rank 1 does outrank it, the rank is a live signal | 6.14    | 4.79    | pass  | 4.71     | 1.66     | pass   |

First-guess weights fail: Day-old hype (40 upvotes, 100 stars, 300 likes) loses to a week-old paper 10x as used. Final weights fail: none.

## Top 10 on 7 sample days

Score is the sum of the terms before decay times the Decay column. Why is the two largest terms, as the page would show them.

### 2026-12-14 (latest day), 612 papers in the 14-day window

Top 10 shares 5 papers with the first-guess 3-day half-life and 3 with the assumed-inputs ranking below.

Inputs absent (stars, X likes, techniques not stored):

| #   | Paper                                                                               | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay                                                               | Score    | Why                     |
| --- | ----------------------------------------------------------------------------------- | ----- | --- | ------- | ------ | ----- | ------- | ---- | ---- | ----- | -------------------------------------------------------------------------------- | -------- | ----------------------- |
| 1   | Vidu S3: Real-Time Interaction, Editing, and Code-Driven Gaming (2612.05429)        | 7.0   | 209 | 1       | 1      | -     | -       | -    | 3    | 0.50  | upv 5.35 + story 2.90 + model 1.20 + stars 0.00 + x 0.00 + tech 0.00 + rank 1.86 | **5.65** | 209 upvotes, 1 stories  |
| 2   | Qwen-SVG: Unified Vision-Language-Audio Generation via Pure Code Repre (2612.15631) | 4.0   | 72  | 0       | 0      | -     | -       | -    | 1    | 0.67  | upv 4.29 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 2.00 | **4.23** | 72 upvotes, 1 hf_rank   |
| 3   | 3D Coding: Foundations, Representations, Methods, Benchmarks, and Appl (2612.17181) | 4.0   | 138 | 0       | 0      | -     | -       | -    | 25   | 0.67  | upv 4.93 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.34 | **3.55** | 138 upvotes, 25 hf_rank |
| 4   | Lento 1.0: Unlocking Real-time Generalist Robot-Use Agents via Minimal (2612.18627) | 1.0   | 43  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 3.78 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.43** | 43 upvotes              |
| 5   | Code as Pixels: Language Model Programs for Better Image Diffusion (2612.17346)     | 4.0   | 41  | 0       | 0      | -     | -       | -    | 14   | 0.67  | upv 3.74 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 1.10 | **3.26** | 41 upvotes, 14 hf_rank  |
| 6   | Coding2Anything (2612.11844)                                                        | 5.0   | 194 | 0       | 0      | -     | -       | -    | -    | 0.61  | upv 5.27 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.21** | 194 upvotes             |
| 7   | Armil: Verifiable Recursive Self-Improvement of AI Infrastructure (2612.11567)      | 6.0   | 13  | 1       | 0      | -     | -       | -    | 57   | 0.55  | upv 2.64 + story 3.10 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.17** | 1 stories, 13 upvotes   |
| 8   | PyRUA-Coder 1.0: Towards a Real-Time Open-World Robot-Use Agent (2612.17172)        | 4.0   | 98  | 0       | 0      | -     | -       | -    | -    | 0.67  | upv 4.60 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.09** | 98 upvotes              |
| 9   | Object Anchor:Scaling Instance-Centric Generative Video Rendering (2612.14777)      | 4.0   | 95  | 0       | 0      | -     | -       | -    | -    | 0.67  | upv 4.56 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.07** | 95 upvotes              |
| 10  | Understanding and Harnessing Latent Knowledge in Large Foundation Mode (2612.17246) | 4.0   | 90  | 0       | 0      | -     | -       | -    | -    | 0.67  | upv 4.51 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.04** | 90 upvotes              |

Inputs assumed (see Bias):

| #   | Paper                                                                               | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay                                                               | Score    | Why                      |
| --- | ----------------------------------------------------------------------------------- | ----- | --- | ------- | ------ | ----- | ------- | ---- | ---- | ----- | -------------------------------------------------------------------------------- | -------- | ------------------------ |
| 1   | Vidu S3: Real-Time Interaction, Editing, and Code-Driven Gaming (2612.05429)        | 7.0   | 209 | 1       | 1      | 1254  | 0       | 0    | 3    | 0.50  | upv 5.35 + story 2.90 + model 1.20 + stars 1.96 + x 0.00 + tech 0.00 + rank 1.86 | **6.63** | 209 upvotes, 1 stories   |
| 2   | Code as Pixels: Language Model Programs for Better Image Diffusion (2612.17346)     | 4.0   | 41  | 0       | 0      | 246   | 2700    | 1    | 14   | 0.67  | upv 3.74 + story 0.00 + model 0.00 + stars 1.07 + x 2.67 + tech 0.80 + rank 1.10 | **6.31** | 41 upvotes, 2700 x_likes |
| 3   | Rethinking Search Agents Beyond Weights: Harness Evolution via Recursi (2612.15230) | 4.0   | 37  | 0       | 0      | 222   | 1900    | 2    | -    | 0.67  | upv 3.64 + story 0.00 + model 0.00 + stars 1.02 + x 2.40 + tech 1.60 + rank 0.00 | **5.82** | 37 upvotes, 1900 x_likes |
| 4   | Into the Continuum: Efficient Semi-Continuous Diffusion LLMs (2612.16310)           | 4.0   | 23  | 0       | 0      | 138   | 2700    | 2    | 100  | 0.67  | upv 3.18 + story 0.00 + model 0.00 + stars 0.79 + x 2.67 + tech 1.60 + rank 0.00 | **5.54** | 23 upvotes, 2700 x_likes |
| 5   | WeMM-Embedding-Omni: Pushing the Embedding Frontier Across Modalities, (2612.15097) | 5.0   | 63  | 0       | 0      | 378   | 1900    | 1    | 26   | 0.61  | upv 4.16 + story 0.00 + model 0.00 + stars 1.29 + x 2.40 + tech 0.80 + rank 0.28 | **5.44** | 63 upvotes, 1900 x_likes |
| 6   | MobileRUA: An Agent Framework for Household Mobile Manipulation (2612.14377)        | 4.0   | 34  | 0       | 0      | 204   | 2300    | 1    | 98   | 0.67  | upv 3.56 + story 0.00 + model 0.00 + stars 0.98 + x 2.54 + tech 0.80 + rank 0.00 | **5.30** | 34 upvotes, 2300 x_likes |
| 7   | Action-Conditioned Video World Model as a Generalist Robotic Data Plat (2612.18985) | 1.0   | 22  | 0       | 0      | 132   | 300     | 1    | -    | 0.91  | upv 3.14 + story 0.00 + model 0.00 + stars 0.78 + x 1.11 + tech 0.80 + rank 0.00 | **5.27** | 22 upvotes, 300 x_likes  |
| 8   | Qwen-SVG: Unified Vision-Language-Audio Generation via Pure Code Repre (2612.15631) | 4.0   | 72  | 0       | 0      | 432   | 0       | 0    | 1    | 0.67  | upv 4.29 + story 0.00 + model 0.00 + stars 1.36 + x 0.00 + tech 0.00 + rank 2.00 | **5.15** | 72 upvotes, 1 hf_rank    |
| 9   | WearAct: Streaming, High-Quality and Interactive Video Virtual Try-On (2612.13700)  | 6.0   | 60  | 0       | 0      | 360   | 300     | 2    | 12   | 0.55  | upv 4.11 + story 0.00 + model 0.00 + stars 1.26 + x 1.11 + tech 1.60 + rank 1.24 | **5.15** | 60 upvotes, 2 techniques |
| 10  | RSI-Exam 1.0: Benchmarking Recursive Self-Improvement through Executab (2612.12838) | 6.0   | 82  | 0       | 0      | 492   | 2700    | 1    | 79   | 0.55  | upv 4.42 + story 0.00 + model 0.00 + stars 1.43 + x 2.67 + tech 0.80 + rank 0.00 | **5.14** | 82 upvotes, 2700 x_likes |

### 2026-12-11 (3 days earlier), 663 papers in the 14-day window

Top 10 shares 8 papers with the first-guess 3-day half-life and 1 with the assumed-inputs ranking below.

Inputs absent (stars, X likes, techniques not stored):

| #   | Paper                                                                               | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay                                                               | Score    | Why                    |
| --- | ----------------------------------------------------------------------------------- | ----- | --- | ------- | ------ | ----- | ------- | ---- | ---- | ----- | -------------------------------------------------------------------------------- | -------- | ---------------------- |
| 1   | Vidu S3: Real-Time Interaction, Editing, and Code-Driven Gaming (2612.05429)        | 4.0   | 209 | 1       | 1      | -     | -       | -    | -    | 0.67  | upv 5.35 + story 2.90 + model 1.20 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **6.36** | 209 upvotes, 1 stories |
| 2   | 3D Coding: Foundations, Representations, Methods, Benchmarks, and Appl (2612.17181) | 1.0   | 138 | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 4.93 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.47** | 138 upvotes            |
| 3   | Coding2Anything (2612.11844)                                                        | 2.0   | 194 | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 5.27 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.33** | 194 upvotes            |
| 4   | Armil: Verifiable Recursive Self-Improvement of AI Infrastructure (2612.11567)      | 3.0   | 13  | 1       | 0      | -     | -       | -    | -    | 0.74  | upv 2.64 + story 3.10 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.26** | 1 stories, 13 upvotes  |
| 5   | PyRUA-Coder 1.0: Towards a Real-Time Open-World Robot-Use Agent (2612.17172)        | 1.0   | 98  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 4.60 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.16** | 98 upvotes             |
| 6   | Object Anchor:Scaling Instance-Centric Generative Video Rendering (2612.14777)      | 1.0   | 95  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 4.56 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.13** | 95 upvotes             |
| 7   | Understanding and Harnessing Latent Knowledge in Large Foundation Mode (2612.17246) | 1.0   | 90  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 4.51 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.09** | 90 upvotes             |
| 8   | Qwen-SVG: Unified Vision-Language-Audio Generation via Pure Code Repre (2612.15631) | 1.0   | 72  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 4.29 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.89** | 72 upvotes             |
| 9   | CausalViT: A Native Causal Vision Encoder at Million-Token Scale (2612.11463)       | 2.0   | 76  | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 4.34 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.56** | 76 upvotes             |
| 10  | Beyond Motion Copying: Instruction-Guided Character Animation via Inst (2612.15464) | 1.0   | 46  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 3.85 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.49** | 46 upvotes             |

Inputs assumed (see Bias):

| #   | Paper                                                                               | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay                                                               | Score    | Why                      |
| --- | ----------------------------------------------------------------------------------- | ----- | --- | ------- | ------ | ----- | ------- | ---- | ---- | ----- | -------------------------------------------------------------------------------- | -------- | ------------------------ |
| 1   | Rethinking Search Agents Beyond Weights: Harness Evolution via Recursi (2612.15230) | 1.0   | 37  | 0       | 0      | 222   | 1900    | 2    | -    | 0.91  | upv 3.64 + story 0.00 + model 0.00 + stars 1.02 + x 2.40 + tech 1.60 + rank 0.00 | **7.83** | 37 upvotes, 1900 x_likes |
| 2   | Vidu S3: Real-Time Interaction, Editing, and Code-Driven Gaming (2612.05429)        | 4.0   | 209 | 1       | 1      | 1254  | 0       | 0    | -    | 0.67  | upv 5.35 + story 2.90 + model 1.20 + stars 1.96 + x 0.00 + tech 0.00 + rank 0.00 | **7.67** | 209 upvotes, 1 stories   |
| 3   | Code as Pixels: Language Model Programs for Better Image Diffusion (2612.17346)     | 1.0   | 41  | 0       | 0      | 246   | 2700    | 1    | -    | 0.91  | upv 3.74 + story 0.00 + model 0.00 + stars 1.07 + x 2.67 + tech 0.80 + rank 0.00 | **7.49** | 41 upvotes, 2700 x_likes |
| 4   | Into the Continuum: Efficient Semi-Continuous Diffusion LLMs (2612.16310)           | 1.0   | 23  | 0       | 0      | 138   | 2700    | 2    | -    | 0.91  | upv 3.18 + story 0.00 + model 0.00 + stars 0.79 + x 2.67 + tech 1.60 + rank 0.00 | **7.46** | 23 upvotes, 2700 x_likes |
| 5   | MobileRUA: An Agent Framework for Household Mobile Manipulation (2612.14377)        | 1.0   | 34  | 0       | 0      | 204   | 2300    | 1    | -    | 0.91  | upv 3.56 + story 0.00 + model 0.00 + stars 0.98 + x 2.54 + tech 0.80 + rank 0.00 | **7.13** | 34 upvotes, 2300 x_likes |
| 6   | WeMM-Embedding-Omni: Pushing the Embedding Frontier Across Modalities, (2612.15097) | 2.0   | 63  | 0       | 0      | 378   | 1900    | 1    | -    | 0.82  | upv 4.16 + story 0.00 + model 0.00 + stars 1.29 + x 2.40 + tech 0.80 + rank 0.00 | **7.09** | 63 upvotes, 1900 x_likes |
| 7   | RSI-Exam 1.0: Benchmarking Recursive Self-Improvement through Executab (2612.12838) | 3.0   | 82  | 0       | 0      | 492   | 2700    | 1    | -    | 0.74  | upv 4.42 + story 0.00 + model 0.00 + stars 1.43 + x 2.67 + tech 0.80 + rank 0.00 | **6.92** | 82 upvotes, 2700 x_likes |
| 8   | WorldRender: A Multi-Modal and Multi-Fidelity Dataset for Proxy-Condit (2612.11702) | 4.0   | 91  | 0       | 0      | 546   | 1900    | 2    | -    | 0.67  | upv 4.52 + story 0.00 + model 0.00 + stars 1.49 + x 2.40 + tech 1.60 + rank 0.00 | **6.73** | 91 upvotes, 1900 x_likes |
| 9   | SAMTok-v2: A Flexible-Prompt Object Tokenizer with Dense Grounded Data (2612.14240) | 2.0   | 36  | 0       | 0      | 216   | 700     | 2    | -    | 0.82  | upv 3.61 + story 0.00 + model 0.00 + stars 1.00 + x 1.66 + tech 1.60 + rank 0.00 | **6.46** | 36 upvotes, 700 x_likes  |
| 10  | Planopolis: From a Single Layout to a Realistic 3D Urban World (2612.16851)         | 1.0   | 34  | 0       | 0      | 204   | 700     | 1    | -    | 0.91  | upv 3.56 + story 0.00 + model 0.00 + stars 0.98 + x 1.66 + tech 0.80 + rank 0.00 | **6.33** | 34 upvotes, 700 x_likes  |

### 2026-12-07 (7 days earlier), 644 papers in the 14-day window

Top 10 shares 6 papers with the first-guess 3-day half-life and 4 with the assumed-inputs ranking below.

Inputs absent (stars, X likes, techniques not stored):

| #   | Paper                                                                               | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay                                                               | Score    | Why                   |
| --- | ----------------------------------------------------------------------------------- | ----- | --- | ------- | ------ | ----- | ------- | ---- | ---- | ----- | -------------------------------------------------------------------------------- | -------- | --------------------- |
| 1   | CoRe: Jointly Learning Contextual Representations for Understanding an (2611.31397) | 1.0   | 15  | 1       | 0      | -     | -       | -    | -    | 0.91  | upv 2.77 + story 2.83 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **5.08** | 1 stories, 15 upvotes |
| 2   | ORGWorld: Benchmarking AI Agents as Collaborative Coworkers in Realist (2612.04464) | 1.0   | 81  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 4.41 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.99** | 81 upvotes            |
| 3   | MiniMax Sparse Attention 2: Hardware-Efficient Long-Context Modeling a (2612.07395) | 1.0   | 59  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 4.09 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.71** | 59 upvotes            |
| 4   | CodeV: Taming Video Generation via Agentic Coding (2612.07890)                      | 1.0   | 42  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 3.76 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.41** | 42 upvotes            |
| 5   | Recurloop Transformer: Superposition Across Depth and Tokens (2612.03907)           | 4.0   | 146 | 0       | 0      | -     | -       | -    | -    | 0.67  | upv 4.99 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.36** | 146 upvotes           |
| 6   | Time to Ground: Can GUI Grounding Match Human Efficiency? (2611.41659)              | 4.0   | 134 | 0       | 0      | -     | -       | -    | -    | 0.67  | upv 4.91 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.30** | 134 upvotes           |
| 7   | PokéWorld: Training Video World Models for an Hours-Long Role-Playing  (2612.07628) | 1.0   | 37  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 3.64 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.29** | 37 upvotes            |
| 8   | Seoul World Model 2: Agentic Simulation of a Real City from Ground to  (2612.05086) | 4.0   | 121 | 0       | 0      | -     | -       | -    | -    | 0.67  | upv 4.80 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.23** | 121 upvotes           |
| 9   | Toward Social World Models: Emergent Stories and Playable Cinematic Wo (2611.35062) | 1.0   | 33  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 3.53 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.19** | 33 upvotes            |
| 10  | Agentic Geometric Perception (2612.06322)                                           | 4.0   | 95  | 0       | 0      | -     | -       | -    | -    | 0.67  | upv 4.56 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.07** | 95 upvotes            |

Inputs assumed (see Bias):

| #   | Paper                                                                               | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay                                                               | Score    | Why                       |
| --- | ----------------------------------------------------------------------------------- | ----- | --- | ------- | ------ | ----- | ------- | ---- | ---- | ----- | -------------------------------------------------------------------------------- | -------- | ------------------------- |
| 1   | CoRe: Jointly Learning Contextual Representations for Understanding an (2611.31397) | 1.0   | 15  | 1       | 0      | 90    | 300     | 1    | -    | 0.91  | upv 2.77 + story 2.83 + model 0.00 + stars 0.62 + x 1.11 + tech 0.80 + rank 0.00 | **7.37** | 1 stories, 15 upvotes     |
| 2   | BLIP-3D: Fully Open Recipe and Data for Unified Text-to-3D and Image-t (2612.04855) | 1.0   | 23  | 0       | 0      | 138   | 1500    | 1    | -    | 0.91  | upv 3.18 + story 0.00 + model 0.00 + stars 0.79 + x 2.22 + tech 0.80 + rank 0.00 | **6.33** | 23 upvotes, 1500 x_likes  |
| 3   | GigaWorld-Policy-0.6: Learning Dexterous Manipulation from Human Video (2611.40739) | 1.0   | 16  | 0       | 0      | 96    | 1900    | 1    | -    | 0.91  | upv 2.83 + story 0.00 + model 0.00 + stars 0.64 + x 2.40 + tech 0.80 + rank 0.00 | **6.04** | 16 upvotes, 1900 x_likes  |
| 4   | PokéWorld: Training Video World Models for an Hours-Long Role-Playing  (2612.07628) | 1.0   | 37  | 0       | 0      | 222   | 0       | 2    | -    | 0.91  | upv 3.64 + story 0.00 + model 0.00 + stars 1.02 + x 0.00 + tech 1.60 + rank 0.00 | **5.66** | 37 upvotes, 2 techniques  |
| 5   | Denoising Predictive Coding: End-to-End Generative World Models (2612.07941)        | 1.0   | 15  | 0       | 0      | 90    | 1100    | 1    | -    | 0.91  | upv 2.77 + story 0.00 + model 0.00 + stars 0.62 + x 1.99 + tech 0.80 + rank 0.00 | **5.60** | 15 upvotes, 1100 x_likes  |
| 6   | Level of Detail Attention: Allocating Resolution Instead of Sparsity (2612.06330)   | 1.0   | 19  | 0       | 0      | 114   | 700     | 1    | -    | 0.91  | upv 3.00 + story 0.00 + model 0.00 + stars 0.71 + x 1.66 + tech 0.80 + rank 0.00 | **5.59** | 19 upvotes, 700 x_likes   |
| 7   | MiniMax Sparse Attention 2: Hardware-Efficient Long-Context Modeling a (2612.07395) | 1.0   | 59  | 0       | 0      | 354   | 0       | 1    | -    | 0.91  | upv 4.09 + story 0.00 + model 0.00 + stars 1.25 + x 0.00 + tech 0.80 + rank 0.00 | **5.57** | 59 upvotes, 354 stars     |
| 8   | Beers: Unlocking Pixel-Space Generation in Pretrained Vision-Language  (2612.03216) | 5.0   | 111 | 0       | 0      | 666   | 1100    | 1    | -    | 0.61  | upv 4.72 + story 0.00 + model 0.00 + stars 1.60 + x 1.99 + tech 0.80 + rank 0.00 | **5.55** | 111 upvotes, 1100 x_likes |
| 9   | Freehand: The Bitter Lesson Comes to Agent Harnesses (2612.02442)                   | 6.0   | 120 | 0       | 0      | 720   | 2300    | 1    | -    | 0.55  | upv 4.80 + story 0.00 + model 0.00 + stars 1.64 + x 2.54 + tech 0.80 + rank 0.00 | **5.40** | 120 upvotes, 2300 x_likes |
| 10  | ORGWorld: Benchmarking AI Agents as Collaborative Coworkers in Realist (2612.04464) | 1.0   | 81  | 0       | 0      | 486   | 0       | 0    | -    | 0.91  | upv 4.41 + story 0.00 + model 0.00 + stars 1.42 + x 0.00 + tech 0.00 + rank 0.00 | **5.28** | 81 upvotes, 486 stars     |

### 2026-11-30 (14 days earlier), 489 papers in the 14-day window

Top 10 shares 7 papers with the first-guess 3-day half-life and 4 with the assumed-inputs ranking below.

Inputs absent (stars, X likes, techniques not stored):

| #   | Paper                                                                               | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay                                                               | Score    | Why                   |
| --- | ----------------------------------------------------------------------------------- | ----- | --- | ------- | ------ | ----- | ------- | ---- | ---- | ----- | -------------------------------------------------------------------------------- | -------- | --------------------- |
| 1   | EponaX: Recipes for Training and Deploying World-Action Models in the  (2611.35081) | 1.0   | 118 | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 4.78 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.33** | 118 upvotes           |
| 2   | ProxyGenBench: Benchmarking Proxy-Guided Video Generation (2611.34457)              | 4.0   | 37  | 1       | 0      | -     | -       | -    | -    | 0.67  | upv 3.64 + story 2.56 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.17** | 37 upvotes, 1 stories |
| 3   | BaseRSI: Recursive Self-Improvement of a Base Vision-Language Model vi (2611.24578) | 1.0   | 78  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 4.37 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.96** | 78 upvotes            |
| 4   | LongWM-Bench: Benchmarking Persistent and Navigable Worlds over Long-H (2611.36088) | 1.0   | 61  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 4.13 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.74** | 61 upvotes            |
| 5   | LightDecision-1: An Open-Vocabulary Probabilistic Multimodal Decision  (2611.37375) | 1.0   | 54  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 4.01 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.63** | 54 upvotes            |
| 6   | MediaStormBench-CameraLog: Can Multimodal Models Identify a Camera's L (2611.32172) | 1.0   | 52  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 3.97 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.60** | 52 upvotes            |
| 7   | Maco-RL: Scaling Agent Capabilities with Mixed-Task Reinforcement Lear (2611.34703) | 1.0   | 44  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 3.81 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.45** | 44 upvotes            |
| 8   | Stable Gated DeltaNet-2: Understanding and Mitigating Recurrent State  (2611.34051) | 4.0   | 144 | 0       | 0      | -     | -       | -    | -    | 0.67  | upv 4.98 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.35** | 144 upvotes           |
| 9   | KVAE-3.0: Extending Tokenizers Capabilities with Latent Alignment (2611.36545)      | 1.0   | 36  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 3.61 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.27** | 36 upvotes            |
| 10  | OS-Omni: Benchmarking Generalist Computer-Using Agents on Long-Horizon (2611.34232) | 4.0   | 128 | 0       | 0      | -     | -       | -    | -    | 0.67  | upv 4.86 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.27** | 128 upvotes           |

Inputs assumed (see Bias):

| #   | Paper                                                                               | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay                                                               | Score    | Why                      |
| --- | ----------------------------------------------------------------------------------- | ----- | --- | ------- | ------ | ----- | ------- | ---- | ---- | ----- | -------------------------------------------------------------------------------- | -------- | ------------------------ |
| 1   | SuperNav-1.5: Structured Spatial Memory For Agentic Navigation Systems (2611.29912) | 1.0   | 29  | 0       | 0      | 174   | 2700    | 1    | -    | 0.91  | upv 3.40 + story 0.00 + model 0.00 + stars 0.90 + x 2.67 + tech 0.80 + rank 0.00 | **7.03** | 29 upvotes, 2700 x_likes |
| 2   | KVAE-3.0: Extending Tokenizers Capabilities with Latent Alignment (2611.36545)      | 1.0   | 36  | 0       | 0      | 216   | 1500    | 1    | -    | 0.91  | upv 3.61 + story 0.00 + model 0.00 + stars 1.00 + x 2.22 + tech 0.80 + rank 0.00 | **6.91** | 36 upvotes, 1500 x_likes |
| 3   | RoboHarness-RL: Agentic Reinforcement Learning for VLM-Based Robot Man (2611.32016) | 1.0   | 16  | 0       | 0      | 96    | 1500    | 2    | -    | 0.91  | upv 2.83 + story 0.00 + model 0.00 + stars 0.64 + x 2.22 + tech 1.60 + rank 0.00 | **6.61** | 16 upvotes, 1500 x_likes |
| 4   | DMTP: A Better First Token for Block Drafting via MTP (2611.37561)                  | 1.0   | 24  | 0       | 0      | 144   | 1900    | 1    | -    | 0.91  | upv 3.22 + story 0.00 + model 0.00 + stars 0.81 + x 2.40 + tech 0.80 + rank 0.00 | **6.55** | 24 upvotes, 1900 x_likes |
| 5   | ProxyGenBench: Benchmarking Proxy-Guided Video Generation (2611.34457)              | 4.0   | 37  | 1       | 0      | 222   | 700     | 1    | -    | 0.67  | upv 3.64 + story 2.56 + model 0.00 + stars 1.02 + x 1.66 + tech 0.80 + rank 0.00 | **6.51** | 37 upvotes, 1 stories    |
| 6   | Mining and Simulating Engineer Workflows for Agentic CAD Modeling (2611.38444)      | 1.0   | 20  | 0       | 0      | 120   | 2300    | 1    | -    | 0.91  | upv 3.04 + story 0.00 + model 0.00 + stars 0.73 + x 2.54 + tech 0.80 + rank 0.00 | **6.45** | 20 upvotes, 2300 x_likes |
| 7   | REE: A Scientific Research Entrance Exam for AI Agents (2611.34646)                 | 1.0   | 31  | 0       | 0      | 186   | 700     | 1    | -    | 0.91  | upv 3.47 + story 0.00 + model 0.00 + stars 0.93 + x 1.66 + tech 0.80 + rank 0.00 | **6.21** | 31 upvotes, 700 x_likes  |
| 8   | Stable Gated DeltaNet-2: Understanding and Mitigating Recurrent State  (2611.34051) | 4.0   | 144 | 0       | 0      | 864   | 700     | 1    | -    | 0.67  | upv 4.98 + story 0.00 + model 0.00 + stars 1.74 + x 1.66 + tech 0.80 + rank 0.00 | **6.18** | 144 upvotes, 864 stars   |
| 9   | MediaStormBench-CameraLog: Can Multimodal Models Identify a Camera's L (2611.32172) | 1.0   | 52  | 0       | 0      | 312   | 0       | 2    | -    | 0.91  | upv 3.97 + story 0.00 + model 0.00 + stars 1.19 + x 0.00 + tech 1.60 + rank 0.00 | **6.12** | 52 upvotes, 2 techniques |
| 10  | FiatLux: Video Relighting with Lightgrams and Reciprocal Illumination  (2611.35735) | 1.0   | 14  | 0       | 0      | 84    | 2300    | 1    | -    | 0.91  | upv 2.71 + story 0.00 + model 0.00 + stars 0.59 + x 2.54 + tech 0.80 + rank 0.00 | **6.02** | 14 upvotes, 2300 x_likes |

### 2026-11-14 (30 days earlier), 371 papers in the 14-day window

Top 10 shares 9 papers with the first-guess 3-day half-life and 5 with the assumed-inputs ranking below.

Inputs absent (stars, X likes, techniques not stored):

| #   | Paper                                                                               | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay                                                               | Score    | Why        |
| --- | ----------------------------------------------------------------------------------- | ----- | --- | ------- | ------ | ----- | ------- | ---- | ---- | ----- | -------------------------------------------------------------------------------- | -------- | ---------- |
| 1   | SO-Arena: Benchmarking the Capability Spectrum and Reliability of Syst (2611.15777) | 2.0   | 66  | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 4.20 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.45** | 66 upvotes |
| 2   | BirdDreams: Joint Perspective and BEV Video Generation for a Plausible (2611.14815) | 2.0   | 57  | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 4.06 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.33** | 57 upvotes |
| 3   | G-STAR: Group-Scaled Token Capacity for Deeply Compressed Autoregressi (2611.13004) | 2.0   | 46  | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 3.85 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.16** | 46 upvotes |
| 4   | Duo: A Reciprocal World Model for Full-Duplex Interaction (2611.15131)              | 2.0   | 46  | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 3.85 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.16** | 46 upvotes |
| 5   | Open Vision Banana: A Fully Open Recipe for Generative Visual Percepti (2611.15844) | 2.0   | 42  | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 3.76 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.09** | 42 upvotes |
| 6   | PhysLoop: Harnessing LLMs' Physics Awareness for Self-Improving Video  (2611.16748) | 2.0   | 41  | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 3.74 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.07** | 41 upvotes |
| 7   | Actor, Judge, or Teacher? Understanding Decision Models in Long-Horizo (2611.17167) | 2.0   | 40  | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 3.71 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.05** | 40 upvotes |
| 8   | Ropedia Xperience 2: A Gold Standard for Scaling Physical AI Environme (2611.17060) | 2.0   | 35  | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 3.58 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **2.94** | 35 upvotes |
| 9   | Scaling Mathematical Proof Supervision from Structured Textbooks (2610.40394)       | 3.0   | 48  | 0       | 0      | -     | -       | -    | -    | 0.74  | upv 3.89 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **2.89** | 48 upvotes |
| 10  | On the Design of Hyper-Connections: Simplification, Stability, and Sca (2611.05984) | 2.0   | 32  | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 3.50 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **2.87** | 32 upvotes |

Inputs assumed (see Bias):

| #   | Paper                                                                               | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay                                                               | Score    | Why                      |
| --- | ----------------------------------------------------------------------------------- | ----- | --- | ------- | ------ | ----- | ------- | ---- | ---- | ----- | -------------------------------------------------------------------------------- | -------- | ------------------------ |
| 1   | Read Less, Solve More: Token-Efficient Sparse Reading of External Cont (2608.22237) | 3.0   | 24  | 0       | 0      | 144   | 2700    | 2    | -    | 0.74  | upv 3.22 + story 0.00 + model 0.00 + stars 0.81 + x 2.67 + tech 1.60 + rank 0.00 | **6.17** | 24 upvotes, 2700 x_likes |
| 2   | Open Vision Banana: A Fully Open Recipe for Generative Visual Percepti (2611.15844) | 2.0   | 42  | 0       | 0      | 252   | 700     | 1    | -    | 0.82  | upv 3.76 + story 0.00 + model 0.00 + stars 1.08 + x 1.66 + tech 0.80 + rank 0.00 | **5.99** | 42 upvotes, 700 x_likes  |
| 3   | Actor, Judge, or Teacher? Understanding Decision Models in Long-Horizo (2611.17167) | 2.0   | 40  | 0       | 0      | 240   | 700     | 1    | -    | 0.82  | upv 3.71 + story 0.00 + model 0.00 + stars 1.05 + x 1.66 + tech 0.80 + rank 0.00 | **5.93** | 40 upvotes, 700 x_likes  |
| 4   | The Value of Thinking: Learning When to Reason in Hybrid Decision Mode (2611.16961) | 2.0   | 10  | 0       | 0      | 60    | 2300    | 1    | -    | 0.82  | upv 2.40 + story 0.00 + model 0.00 + stars 0.47 + x 2.54 + tech 0.80 + rank 0.00 | **5.10** | 2300 x_likes, 10 upvotes |
| 5   | TTB: Test-time Baking for Efficient Rendering of Decoder-only View Syn (2611.17331) | 2.0   | 27  | 0       | 0      | 162   | 0       | 2    | -    | 0.82  | upv 3.33 + story 0.00 + model 0.00 + stars 0.87 + x 0.00 + tech 1.60 + rank 0.00 | **4.76** | 27 upvotes, 2 techniques |
| 6   | PhysLoop: Harnessing LLMs' Physics Awareness for Self-Improving Video  (2611.16748) | 2.0   | 41  | 0       | 0      | 246   | 0       | 1    | -    | 0.82  | upv 3.74 + story 0.00 + model 0.00 + stars 1.07 + x 0.00 + tech 0.80 + rank 0.00 | **4.60** | 41 upvotes, 246 stars    |
| 7   | SO-Arena: Benchmarking the Capability Spectrum and Reliability of Syst (2611.15777) | 2.0   | 66  | 0       | 0      | 396   | 0       | 0    | -    | 0.82  | upv 4.20 + story 0.00 + model 0.00 + stars 1.31 + x 0.00 + tech 0.00 + rank 0.00 | **4.53** | 66 upvotes, 396 stars    |
| 8   | Fast and Exact Relative-Position Attention via Structure-Aware Kernels (2611.01182) | 6.0   | 25  | 0       | 0      | 150   | 1900    | 2    | -    | 0.55  | upv 3.26 + story 0.00 + model 0.00 + stars 0.83 + x 2.40 + tech 1.60 + rank 0.00 | **4.46** | 25 upvotes, 1900 x_likes |
| 9   | World In-Context Learning for Agentic Robot Manipulation (2611.12885)               | 4.0   | 46  | 0       | 0      | 276   | 0       | 2    | -    | 0.67  | upv 3.85 + story 0.00 + model 0.00 + stars 1.12 + x 0.00 + tech 1.60 + rank 0.00 | **4.42** | 46 upvotes, 2 techniques |
| 10  | Ropedia Xperience 2: A Gold Standard for Scaling Physical AI Environme (2611.17060) | 2.0   | 35  | 0       | 0      | 210   | 0       | 1    | -    | 0.82  | upv 3.58 + story 0.00 + model 0.00 + stars 0.99 + x 0.00 + tech 0.80 + rank 0.00 | **4.41** | 35 upvotes, 210 stars    |

### 2026-10-15 (60 days earlier), 716 papers in the 14-day window

Top 10 shares 6 papers with the first-guess 3-day half-life and 3 with the assumed-inputs ranking below.

Inputs absent (stars, X likes, techniques not stored):

| #   | Paper                                                                               | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay                                                               | Score    | Why                   |
| --- | ----------------------------------------------------------------------------------- | ----- | --- | ------- | ------ | ----- | ------- | ---- | ---- | ----- | -------------------------------------------------------------------------------- | -------- | --------------------- |
| 1   | RSI-Anything: Unlocking Recursive Self-Improvement with World Models (2610.13912)   | 4.0   | 35  | 1       | 0      | -     | -       | -    | -    | 0.67  | upv 3.58 + story 2.76 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **4.27** | 35 upvotes, 1 stories |
| 2   | Jeva: System One Models from First Principles (2610.18773)                          | 2.0   | 129 | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 4.87 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.99** | 129 upvotes           |
| 3   | Urbex: Agentic Spatial Grounding for City-Scale 3D Scenes (2610.18356)              | 2.0   | 113 | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 4.74 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.89** | 113 upvotes           |
| 4   | Cortex: Consolidating Context into Parametric Memory (2610.20399)                   | 1.0   | 70  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 4.26 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.86** | 70 upvotes            |
| 5   | Any Time, Any Space: A World-State-Centric Framework for Agentic Video (2610.20571) | 1.0   | 59  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 4.09 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.71** | 59 upvotes            |
| 6   | GreenWAM: A World Foundation Model for Robotics (2610.18774)                        | 2.0   | 90  | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 4.51 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.70** | 90 upvotes            |
| 7   | Player-1: Learning to Play from Synthetic Experience (2610.20584)                   | 1.0   | 57  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 4.06 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.68** | 57 upvotes            |
| 8   | ActionOPD: Distilling Decisions, Not Tokens (2610.19820)                            | 1.0   | 55  | 0       | 0      | -     | -       | -    | -    | 0.91  | upv 4.03 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.65** | 55 upvotes            |
| 9   | Harness^2: Recursive Agent Harnessing for an Open World (2610.14224)                | 2.0   | 82  | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 4.42 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.62** | 82 upvotes            |
| 10  | VideoJev: System One Model for Video Understanding and Interaction (2610.18615)     | 2.0   | 82  | 0       | 0      | -     | -       | -    | -    | 0.82  | upv 4.42 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.62** | 82 upvotes            |

Inputs assumed (see Bias):

| #   | Paper                                                                               | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay                                                               | Score    | Why                       |
| --- | ----------------------------------------------------------------------------------- | ----- | --- | ------- | ------ | ----- | ------- | ---- | ---- | ----- | -------------------------------------------------------------------------------- | -------- | ------------------------- |
| 1   | Cortex: Consolidating Context into Parametric Memory (2610.20399)                   | 1.0   | 70  | 0       | 0      | 420   | 2300    | 1    | -    | 0.91  | upv 4.26 + story 0.00 + model 0.00 + stars 1.34 + x 2.54 + tech 0.80 + rank 0.00 | **8.11** | 70 upvotes, 2300 x_likes  |
| 2   | Harness^2: Recursive Agent Harnessing for an Open World (2610.14224)                | 2.0   | 82  | 0       | 0      | 492   | 1900    | 2    | -    | 0.82  | upv 4.42 + story 0.00 + model 0.00 + stars 1.43 + x 2.40 + tech 1.60 + rank 0.00 | **8.08** | 82 upvotes, 1900 x_likes  |
| 3   | Urbex: Agentic Spatial Grounding for City-Scale 3D Scenes (2610.18356)              | 2.0   | 113 | 0       | 0      | 678   | 2700    | 1    | -    | 0.82  | upv 4.74 + story 0.00 + model 0.00 + stars 1.61 + x 2.67 + tech 0.80 + rank 0.00 | **8.05** | 113 upvotes, 2700 x_likes |
| 4   | Doc2Harness: Benchmarking LLMs on Long-Horizon Harness Engineering of  (2610.20344) | 1.0   | 35  | 0       | 0      | 210   | 2700    | 2    | -    | 0.91  | upv 3.58 + story 0.00 + model 0.00 + stars 0.99 + x 2.67 + tech 1.60 + rank 0.00 | **8.01** | 35 upvotes, 2700 x_likes  |
| 5   | More Methods, Better Agents? A Reality Check on Self-Distillation in A (2610.19789) | 1.0   | 33  | 0       | 0      | 198   | 1900    | 2    | -    | 0.91  | upv 3.53 + story 0.00 + model 0.00 + stars 0.96 + x 2.40 + tech 1.60 + rank 0.00 | **7.68** | 33 upvotes, 1900 x_likes  |
| 6   | Next-Concept Modeling: Fast, Parallel Coarse-to-Fine Text Generation (2610.14162)   | 1.0   | 38  | 0       | 0      | 228   | 2300    | 1    | -    | 0.91  | upv 3.66 + story 0.00 + model 0.00 + stars 1.03 + x 2.54 + tech 0.80 + rank 0.00 | **7.28** | 38 upvotes, 2300 x_likes  |
| 7   | Multi-Stream Attention Residuals (2610.13630)                                       | 3.0   | 43  | 0       | 0      | 258   | 2300    | 2    | -    | 0.74  | upv 3.78 + story 0.00 + model 0.00 + stars 1.09 + x 2.54 + tech 1.60 + rank 0.00 | **6.70** | 43 upvotes, 2300 x_likes  |
| 8   | RuleTrek: Benchmarking Agentic Rule Reasoning in Complex Scenarios (2610.19698)     | 1.0   | 25  | 0       | 0      | 150   | 1900    | 1    | -    | 0.91  | upv 3.26 + story 0.00 + model 0.00 + stars 0.83 + x 2.40 + tech 0.80 + rank 0.00 | **6.60** | 25 upvotes, 1900 x_likes  |
| 9   | AesCode: Aesthetic Code Generation with Decoupled Cross-Modal Rewards (2610.18860)  | 2.0   | 28  | 0       | 0      | 168   | 2700    | 1    | -    | 0.82  | upv 3.37 + story 0.00 + model 0.00 + stars 0.88 + x 2.67 + tech 0.80 + rank 0.00 | **6.33** | 28 upvotes, 2700 x_likes  |
| 10  | Seeing, Maintaining, and Learning: The Evolution of Multimodal Agent M (2610.19366) | 1.0   | 49  | 0       | 0      | 294   | 0       | 2    | -    | 0.91  | upv 3.91 + story 0.00 + model 0.00 + stars 1.16 + x 0.00 + tech 1.60 + rank 0.00 | **6.04** | 49 upvotes, 2 techniques  |

### 2026-09-20 (85 days earlier), 105 papers in the 14-day window

Top 10 shares 7 papers with the first-guess 3-day half-life and 5 with the assumed-inputs ranking below.

Inputs absent (stars, X likes, techniques not stored):

| #   | Paper                                                                               | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay                                                               | Score    | Why         |
| --- | ----------------------------------------------------------------------------------- | ----- | --- | ------- | ------ | ----- | ------- | ---- | ---- | ----- | -------------------------------------------------------------------------------- | -------- | ----------- |
| 1   | DeepSeek-V4.1-Flash: Pushing the Limits of KV Cache Compression (2609.19969)        | 3.0   | 214 | 0       | 0      | -     | -       | -    | -    | 0.74  | upv 5.37 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.99** | 214 upvotes |
| 2   | LimiX-2: A Contextual Mechanism Network Towards General Structured-Dat (2609.17488) | 4.0   | 160 | 0       | 0      | -     | -       | -    | -    | 0.67  | upv 5.08 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.42** | 160 upvotes |
| 3   | SoL-Pi: Recursively Scaling Auto-Research Loops for Efficient Agent Ha (2609.20519) | 3.0   | 89  | 0       | 0      | -     | -       | -    | -    | 0.74  | upv 4.50 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.34** | 89 upvotes  |
| 4   | An Empirical Study of Harness Design for Coding Agents (2609.20804)                 | 3.0   | 60  | 0       | 0      | -     | -       | -    | -    | 0.74  | upv 4.11 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.05** | 60 upvotes  |
| 5   | Atria Dawn: The Dawn of Agentic Superintelligence (2609.15818)                      | 6.0   | 243 | 0       | 0      | -     | -       | -    | -    | 0.55  | upv 5.50 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **3.03** | 243 upvotes |
| 6   | Vidu S2: Real-Time Interactive, Editable, and Spatial Video Generation (2609.11638) | 6.0   | 213 | 0       | 0      | -     | -       | -    | -    | 0.55  | upv 5.37 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **2.96** | 213 upvotes |
| 7   | When EOS Tokens Disagree: Understanding Length Inflation in On-Policy  (2609.20511) | 3.0   | 48  | 0       | 0      | -     | -       | -    | -    | 0.74  | upv 3.89 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **2.89** | 48 upvotes  |
| 8   | ScienceIDE: Turning World's Scientific Codebase into Agent Learnable E (2609.19134) | 4.0   | 71  | 0       | 0      | -     | -       | -    | -    | 0.67  | upv 4.28 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **2.88** | 71 upvotes  |
| 9   | StepAudio 3 Realtime Technical Report (2609.14005)                                  | 5.0   | 107 | 0       | 0      | -     | -       | -    | -    | 0.61  | upv 4.68 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **2.85** | 107 upvotes |
| 10  | JEPA-Anything: Learning Predictive Models across Different Worlds (2609.20800)      | 3.0   | 44  | 0       | 0      | -     | -       | -    | -    | 0.74  | upv 3.81 + story 0.00 + model 0.00 + stars 0.00 + x 0.00 + tech 0.00 + rank 0.00 | **2.83** | 44 upvotes  |

Inputs assumed (see Bias):

| #   | Paper                                                                               | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay                                                               | Score    | Why                       |
| --- | ----------------------------------------------------------------------------------- | ----- | --- | ------- | ------ | ----- | ------- | ---- | ---- | ----- | -------------------------------------------------------------------------------- | -------- | ------------------------- |
| 1   | Dream-RSI: Recursive Self-Improvement through Evolving Worlds (2609.14858)          | 6.0   | 144 | 0       | 0      | 864   | 2700    | 1    | -    | 0.55  | upv 4.98 + story 0.00 + model 0.00 + stars 1.74 + x 2.67 + tech 0.80 + rank 0.00 | **5.62** | 144 upvotes, 2700 x_likes |
| 2   | VC-Attention: Value Smoothing and Softmax Casting for Low-bit Attentio (2609.15810) | 4.0   | 25  | 0       | 0      | 150   | 2700    | 2    | -    | 0.67  | upv 3.26 + story 0.00 + model 0.00 + stars 0.83 + x 2.67 + tech 1.60 + rank 0.00 | **5.62** | 25 upvotes, 2700 x_likes  |
| 3   | DeepSeek-V4.1-Flash: Pushing the Limits of KV Cache Compression (2609.19969)        | 3.0   | 214 | 0       | 0      | 1284  | 0       | 0    | -    | 0.74  | upv 5.37 + story 0.00 + model 0.00 + stars 1.97 + x 0.00 + tech 0.00 + rank 0.00 | **5.45** | 214 upvotes, 1284 stars   |
| 4   | ModularRSI: Modular and Generalizable Recursive Harness Self-Improveme (2609.14857) | 5.0   | 53  | 0       | 0      | 318   | 2300    | 1    | -    | 0.61  | upv 3.99 + story 0.00 + model 0.00 + stars 1.20 + x 2.54 + tech 0.80 + rank 0.00 | **5.20** | 53 upvotes, 2300 x_likes  |
| 5   | RiskChainBench: A Benchmark for Obfuscated Platform Message Restoratio (2609.16900) | 3.0   | 20  | 0       | 0      | 120   | 1900    | 1    | -    | 0.74  | upv 3.04 + story 0.00 + model 0.00 + stars 0.73 + x 2.40 + tech 0.80 + rank 0.00 | **5.18** | 20 upvotes, 1900 x_likes  |
| 6   | LimiX-2: A Contextual Mechanism Network Towards General Structured-Dat (2609.17488) | 4.0   | 160 | 0       | 0      | 960   | 0       | 1    | -    | 0.67  | upv 5.08 + story 0.00 + model 0.00 + stars 1.80 + x 0.00 + tech 0.80 + rank 0.00 | **5.17** | 160 upvotes, 960 stars    |
| 7   | SoL-Pi: Recursively Scaling Auto-Research Loops for Efficient Agent Ha (2609.20519) | 3.0   | 89  | 0       | 0      | 534   | 0       | 1    | -    | 0.74  | upv 4.50 + story 0.00 + model 0.00 + stars 1.47 + x 0.00 + tech 0.80 + rank 0.00 | **5.03** | 89 upvotes, 534 stars     |
| 8   | When EOS Tokens Disagree: Understanding Length Inflation in On-Policy  (2609.20511) | 3.0   | 48  | 0       | 0      | 288   | 0       | 2    | -    | 0.74  | upv 3.89 + story 0.00 + model 0.00 + stars 1.15 + x 0.00 + tech 1.60 + rank 0.00 | **4.93** | 48 upvotes, 2 techniques  |
| 9   | ScienceIDE: Turning World's Scientific Codebase into Agent Learnable E (2609.19134) | 4.0   | 71  | 0       | 0      | 426   | 0       | 2    | -    | 0.67  | upv 4.28 + story 0.00 + model 0.00 + stars 1.35 + x 0.00 + tech 1.60 + rank 0.00 | **4.86** | 71 upvotes, 2 techniques  |
| 10  | Don't Mask the Environment: Observation Supervision Changes How Agents (2609.20715) | 3.0   | 7   | 0       | 0      | 42    | 1900    | 2    | -    | 0.74  | upv 2.08 + story 0.00 + model 0.00 + stars 0.37 + x 2.40 + tech 1.60 + rank 0.00 | **4.79** | 1900 x_likes, 7 upvotes   |
