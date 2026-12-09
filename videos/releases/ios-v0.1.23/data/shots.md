# Shots

Source: the GitHub Actions `ios` workflow, run 48254837903 (push to master at adcc2fc3, 2026-12-09), artifact `ios-screenshots`. These are the UI test journey's screenshots of the app on the live feed (iPhone simulator, 1206x2622). They are not the App Store fixture.

```bash
gh run download 48254837903 -R duyet/aidr -n ios-screenshots -D <dir>
```

`capture.mjs` runs this and copies the three shots the film uses into `capture/`:

| File in capture/ | Artifact file | Scene |
|---|---|---|
| peek-en.png | interaction-peek-menu.png | 1 |
| story-en.png | story-top-en.png | 2 |
| tags-en.png | story-tag-screen-en.png | 3 |

## On screen

These are the headlines and labels in the shots, from the Dec 9, 2026 edition. The film adds no text to the app pictures.

- Scenes 1 and 2: "CIA Shares Secret Economic Intelligence With US AI Firms to Maintain Lead Over China". Summary: "The CIA is sharing secret economic intelligence with US AI firms to help them maintain a lead over China." Scene 2 adds "Image: huggingnews.com", REGULATION · DEC 9, 2026 · 7:36 AM · 9 SOURCES, and the tags #regulation #intelligence #us-china #openai #anthropic #china #economy.
- Scene 1 menu: Open, Like, Share, Copy link.
- Scene 3, the #regulation screen:
  - "CIA Shares Secret Economic Intelligence With US AI Firms to Maintain Lead Over China"
  - "Anthropic Bans Using Claude to Break Cryptography and Expands Model Safeguards"
  - "US Defense Bill Proposes Ban on Chinese Cars and New AI Chip Export Limits"
  - "NDAA Text Targets DUV Lithography and Remote AI Access While Softening Servicing Curbs"
  - "House Introduces Defense Bill to Block Nvidia Blackwell Sales to China for 18 Months"
  - "China Backs Global AI Control Framework After Anthropic CEO's Pause Call"
