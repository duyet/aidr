---
library_name: vidu-s3
pipeline_tag: image-to-video
license: other
license_name: vidu-s3-community-model-license-agreement
license_link: https://huggingface.co/GensPI/Vidu-S3/blob/main/LICENSE
tags:
  - avatar
  - video-editing
  - video-to-video
  - audio-to-video
  - video-generation
  - real-time
---

<div align="center">
  <img src="media/vidu-s3-orca.png" alt="Vidu S orca poster" width="100%">
</div>

# Vidu S3

<p align="center">
  <a href="https://arxiv.org/abs/2612.05429"><img src="https://img.shields.io/badge/Technical%20Report-arXiv-c34545?style=flat" height="20" alt="Vidu S3 technical report on arXiv"></a>
  <a href="https://github.com/shengshu-ai/Vidu-S3"><img src="https://img.shields.io/badge/Code-GitHub-181717?style=flat&amp;logo=github" height="20" alt="Vidu S3 inference code on GitHub"></a>
  <a href=“https://modelscope.cn/models/GensPI/Vidu-S3”><img src="https://img.shields.io/badge/Model-ModelScope-87249a?style=flat&amp;logo=modelscope" height="20" alt="ModelScope models (link pending)" title="ModelScope models (link pending)"></a>
  <br>
  <a href="https://www.vidu.com/vidu-stream/avatar"><img src="https://img.shields.io/badge/Avatar-Website-087db7?style=flat" height="20" alt="Vidu Avatar official website"></a>
  <a href="https://www.vidu.com/vidu-stream/editing"><img src="https://img.shields.io/badge/Editing-Website-087db7?style=flat" height="20" alt="Vidu Editing official website"></a>
  <a href="https://platform.vidu.com/vidu-stream/doc/s2-avatar/realtime/quick-start"><img src="https://img.shields.io/badge/Avatar-API-237a73?style=flat" height="20" alt="Vidu Avatar API documentation"></a>
  <a href="https://platform.vidu.com/vidu-stream/doc/s2-editing/quick-start"><img src="https://img.shields.io/badge/Editing-API-237a73?style=flat" height="20" alt="Vidu Editing API documentation"></a>
  <a href="https://huggingface.co/GensPI/Vidu-S3/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-Vidu%20S3-72a728?style=flat" height="20" alt="Vidu S3 Community Model License Agreement"></a>
</p>

![Avatar follows spoken directions to read, take a red fan, and dance. Editing uses a reference blazer and a text prompt to change the speaker’s outfit, replace her microphone with a sunflower, and add a cracked-ice effect.](media/vidu-s3-overview.png)

## Key features

Vidu S3 offers two real-time video models. Both also support offline inference.

- **Avatar** generates a continuous live stream of an interactive character with lip sync and body movement. Talk to the character, direct its actions, or add reference images as the session unfolds.
- **Editing** transforms a live camera feed or recorded video in real time. Use text, reference images, or both to change the subject's appearance, props, or surroundings while following the source video's motion.
- **Real-time 1080p.** Both models can stream 1080p video on multiple consumer GPUs. See the [technical report](https://arxiv.org/abs/2612.05429) for the inference setup.

Each task has Pro and Mini backbones that share a task-specific refiner.

## Inputs and outputs

| Task | Real-time inputs in Studio | Offline inputs | Output |
| --- | --- | --- | --- |
| Avatar | A default or uploaded first frame, with spoken or typed directions and optional reference images added during the session | An initial portrait, driving audio, and a video prompt or prompt timeline. Optional reference images can take effect at specified times. | Character video with lip sync and body moveme