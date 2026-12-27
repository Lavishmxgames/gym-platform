Español: [evidence-photo-food-estimate.es.md](evidence-photo-food-estimate.es.md)

# Evidence: estimating food from a photo

Evidence pack for issue 212, consulted on 2026-12-26. It informs the decision of issue 213. It recommends nothing to a person and changes no rule.

ADR 0029 forbids automatic nutrition estimates. That stays true until a new ADR says otherwise.

## Scope and limits of this review

* Searches in PubMed, mostly reading abstracts. No full text review, no quality scoring, not a systematic review
* Few studies, small samples, different foods and error measures. The figures are not comparable with each other
* No study was found about Mexican food
* Not reviewed by a health professional (issue 197)

## Short answer

* A photo can give a rough figure. It is not a measurement
* For one photo, errors in energy go from 10% to 20% in one tuned setup to about a third or more with general models
* Larger portions tend to be underestimated
* Over whole days at home, photo methods can miss hundreds of kcal
* The person must confirm and correct the food and the amount

## AI models reading a photo

| Study | What was tested | Result |
| --- | --- | --- |
| [2025](https://doi.org/10.1016/j.cdnut.2025.107556) | 3 general models, 52 standard photos, weighed food | Mean error for energy 35.8% in the two best, 64% to 110% for all nutrients in the third. Larger portions underestimated |
| [2025](https://doi.org/10.3390/nu17040607) | ChatGPT 4, 114 meal photos from survey data | Identified foods well (93%). Poor weight for medium and large portions. 13 nutrients off by more than 10% |
| [2025](https://doi.org/10.1016/j.ajcnut.2025.10.013) | A customised GPT 4o, 714 photos from 57 young adults in Taiwan, weighed records | Energy within 10% to 20%. It recognised 74% of foods from the image alone. Needs clear images and expert checks |
| [2026](https://doi.org/10.1016/j.tjnut.2026.101786) | Open models (Gemma 3), 510 Peruvian lunches from a cookbook | Mean error 108 kcal per serving at best, agreement 45% for calories. Authors: not enough for consumer apps |
| [2026](https://doi.org/10.3390/nu18122017) | 3 models, Japanese, US and packaged food photos | Mean error 117 kcal on the US set. Prompt and model change the result. Salt is poor |
| [2026](https://doi.org/10.3390/nu18172892) | 6 models, Japanese and US meals | The wording of the prompt shifts portion estimates in one direction |

A [2026 preprint](https://doi.org/10.64898/2026.10.21.26365949), not peer reviewed and only a lead: 8 models, mean error 52% to 90%, drinks with sugar by far the worst.

## Photos over whole days

Here people or software estimate from photos taken in daily life. The reference is doubly labelled water, which measures energy spent.

| Study | Who | Result |
| --- | --- | --- |
| [2012](https://doi.org/10.1038/oby.2011.344) | 50 adults, trained analysts, 6 days | 152 kcal per day under, not significant, but the spread was 694 kcal. In an earlier pilot with fewer reminders, 895 kcal under |
| [2017](https://doi.org/10.3390/nu9030312) | 45 adults, trained analysts, 7.5 days | Underreporting of 10% to 12% beyond the expected range |
| [2023](https://doi.org/10.3389/fnut.2023.1255499) | 30 women, app with computer vision | 330 kcal per day under, and no relationship with the reference |
| [2026](https://doi.org/10.1016/j.ajcnut.2026.101452) | Adolescents, trained analysts | Good in the cafeteria, 780 to 890 kcal per day under at home. More underestimation with higher BMI percentile |

## What fails most

| Point | What the evidence says |
| --- | --- |
| Portion size | The main source of error in several studies, worse with large portions |
| Drinks with sugar | Very high error, preprint only |
| Regional food | Little evidence. Peru is the only Latin American study found |
| Mixed dishes, sauces, oils | No figure found. It needs a test with our own meals |
| Mexican food | No study found |

## People at risk

| Study | What it found |
| --- | --- |
| [2017](https://doi.org/10.1016/j.eatbeh.2017.02.002) | 493 students: using calorie trackers went with more eating concern and restraint. It is an association, not a cause |
| [2021](https://doi.org/10.1016/j.eatbeh.2021.101568) | 1357 adults: those tracking for weight or shape more often said the app fed eating disorder symptoms |
| [2021](https://doi.org/10.1016/j.jand.2021.06.311) | Trial, 200 women at low risk, 1 month: no increase in risk |
| [2018](https://doi.org/10.1002/osp4.168) | Trial, 250 adults with overweight, 12 months: no increase in symptoms |

* The trials do not cover people at high risk, and none of these studies tested photo estimates
* The rules of ADR 0029 stay a sensible base: off by default, hide calories, no goals, no streaks, a fixed line that points to professional help

## Datasets and models

| Source | Licence | Commercial use |
| --- | --- | --- |
| [Nutrition5k](https://github.com/google-research-datasets/Nutrition5k) | CC BY 4.0 | Yes, with attribution |
| [SNAPMe](https://agdatacommons.nal.usda.gov/articles/dataset/24856449) | CC BY SA 4.0 | Yes, with attribution and share alike |
| [Food-101](https://huggingface.co/datasets/ethz/food101) | Images belong to their authors, only scientific fair use | No, without permission |

None of these datasets was downloaded into the repository. None was made for Mexican food.

## Commercial models and hosting

Official pages read on 2026-12-26. Terms and prices change, check them again before building. This is not legal advice.

| Provider | Trains on our data | Retention | Free tier | Price per million tokens, input and output |
| --- | --- | --- | --- | --- |
| [Google Gemini API](https://aistudio.google.com/docs/terms), effective 2026-03-23 | Free: yes, and people may review it. Paid: no | Limited period, days not stated | Yes | [3.1 Flash Lite](https://aistudio.google.com/docs/pricing): 0.25 and 1.50 USD |
| [OpenAI API](https://openai.com/policies/services-agreement/), effective 2026-01-01 | No, unless we opt in | [Up to 30 days](https://developers.openai.com/api/docs/guides/your-data) in abuse logs | None found | [gpt-6-luna](https://developers.openai.com/api/docs/pricing): 0.10 and 0.50 USD, image input not confirmed |
| [Anthropic API](https://www.anthropic.com/legal/commercial-terms), effective 2025-06-17 | No | [Content not retained by default](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention), some models keep 30 days | No | [Haiku 5.5](https://platform.claude.com/docs/en/about-claude/pricing): 0.10 and 0.50 USD |
| Open models, [Gemma 4](https://gemma.ai/resources/apache-2/) or [Qwen](https://huggingface.co/Qwen/Qwen3.6-27B) | Runs on our machine | We decide | No fee per photo, we pay the machine | Apache 2.0, commercial use allowed. Check each model card |

* Gemini: no clinical practice or medical advice, account holders are 18 or older, and in the EEA, Switzerland and the UK only the paid service may be offered to users
* OpenAI: minors need the consent of a parent, and protected health information needs a separate agreement
* Charging users for the feature is not forbidden in the terms read. The usage policies and data processing agreements were not read
* [Vercel terms](https://vercel.com/legal/terms): the Hobby plan is only for personal or non commercial use. Charging anyone needs a paid plan
* Owner decision of 2026-12-26: non commercial use for now. Charging is revisited before the feature is offered to others

### Rough cost per photo

An assumption, not a measurement: 1500 input tokens and 300 output tokens per photo.

| Model | Per photo | 450 photos a month, 5 people with 3 a day |
| --- | --- | --- |
| Haiku 5.5 | 0.0003 USD | 0.14 USD |
| Gemini 3.1 Flash Lite | 0.0008 USD | 0.37 USD |

The real number of tokens for an image was not found on the price pages. Measure it in the test.

## What this means for the design

These are proposals for issue 213, not decisions.

* Suggest food names and let the person choose the amount, before any attempt to guess the portion
* Show an estimate as a range or as "approximate", never as a fact, and only when calories are visible
* Save nothing until the person confirms
* Take energy values from a food composition database (issue 191), not from the model
* Before building, test with about 50 weighed meals of our own food, with consent, and set in advance the error that is acceptable
* A health professional reviews the texts and the risks before the pilot
