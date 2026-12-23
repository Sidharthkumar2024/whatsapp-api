# Meta and Google Ads creative workflow

## Draft workflow in Nexa Flow

| Step | Customer controls and saved fields |
| --- | --- |
| Goal | Meta offers Awareness, Traffic, Engagement, Leads, App promotion and Sales. Click to WhatsApp is a separate shortcut. The goal controls the draft's possible conversion locations. A lead draft can record an instant form and follow-up. A website sales draft can record its dataset and event. |
| Audience and budget | Country, city or region notes, age range, gender, interests, budget, duration and start date are stored in the draft. Advantage+ audience and placements are planning choices. Special-category drafts use broad targeting here. |
| Creative | Select the planned format and preview placement. Enter primary text, headline, description and call to action. Upload a JPEG or PNG, or use a public HTTPS image. Generate copy and review it before inserting it. |
| Image variations | In **Integrations → AI creative providers**, connect and test a workspace OpenAI key. In the Meta composer, upload the source image, enter a brief and click Generate image variations. Preview each result and choose which one the draft uses. |
| Review | The draft can be saved and reopened. The readiness check validates plan fields before an operator marks it ready for review. |

Meta format options include single image, video, carousel and collection. Format, Advantage+ and targeting selections are saved planning preferences. They remain subject to the connected account, objective and placement when the operator sets up a campaign in Meta. Advantage+ can treat some audience inputs as suggestions. [Meta objectives](https://business-auth.facebook.com/business/ads/ad-objectives) · [Meta formats](https://business-auth.facebook.com/business/ads/ad-formats) · [Advantage+ audience](https://en-gb.facebook.com/business/ads/meta-advantage-plus/audience) · [Meta special ad categories](https://developers.facebook.com/docs/graph-api/reference/adcampaigngroup/)

The audience picker returns locations, interests and demographic options using the workspace's connected Meta Ads account. Drafts save the returned ID with that account. Demographic searches filter a bounded set of provider-returned results. Current availability depends on the account and permitted campaign category. [Meta targeting search](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/targeting-search)

## Image formats checked against Meta guidance

| Placement | Image preset | Dimensions |
| --- | --- | --- |
| Facebook and Instagram Feed | 4:5 | 1440 × 1800 px |
| Stories and supported Reels image placements | 9:16 | 1440 × 2560 px |
| Square variant | 1:1 | 1080 × 1080 px |

These are image presets. Placement support and text, dimensions and safe areas depend on the selected format and objective. [Facebook Feed](https://business-auth.facebook.com/business/ads-guide/update/image/facebook-feed) · [Instagram Feed](https://en-gb.facebook.com/business/ads-guide/update/image/instagram-feed) · [Instagram Stories](https://en-gb.facebook.com/business/ads-guide/update/image/instagram-story/outcome-engagement) · [Instagram Reels](https://business-auth.facebook.com/business/ads-guide/update/image/instagram-reels)

The Facebook Feed image guide suggests 50–150 primary text characters and a 27-character headline. The Instagram Feed image guide suggests 125 and 40 respectively. Descriptions can be hidden by the placement. The planner counts characters while the operator types and keeps longer Meta drafts editable. [Facebook Feed text guidance](https://en-gb.facebook.com/business/ads-guide/update/image/facebook-feed) · [Instagram Feed text guidance](https://en-gb.facebook.com/business/ads-guide/update/image/instagram-feed)

The image endpoint uses GPT Image 1.5 with the workspace's tested OpenAI key. It accepts only an uploaded image from the workspace operator. The API handles the image format and size, bounds generation to two candidates, stores the result as JPEG, and records model use without retaining the prompt in the application audit. Meta creative and Google Search copy drafts still use the existing text AI workflow. [OpenAI image edit API](https://developers.openai.com/api/reference/resources/images/methods/edit)

## Work requiring provider acceptance

A Leads launch needs the correct Page, conversion location, form or messaging destination and lead retrieval. Website Sales needs a connected dataset and the selected conversion event. Catalog Sales needs a valid product catalog. Confirm eligible placements, special categories, delivery controls and direct provider billing with the actual advertiser's account. [Lead forms](https://business-auth.facebook.com/business/ads/ad-objectives/lead-generation/lead-ads-with-forms) · [Messaging leads](https://secure.facebook.com/business/ads/ad-objectives/lead-generation/lead-ads-with-messaging) · [Sales](https://business-auth.facebook.com/business/ads/ad-objectives/sales) · [Advantage+ Leads](https://business-auth.facebook.com/business/ads/meta-advantage-plus/leads)

The Google plan currently prepares basic Search copy, destination, keywords and budget. A full responsive Search ad assembles multiple text assets. Google Display has its own images and logos, and is a separate creative and publication workflow. [Responsive Search ads](https://support.google.com/google-ads/answer/7684791) · [Responsive Display assets](https://support.google.com/google-ads/answer/17090561)

Live Meta and Google ad creation, ad-set publication, spend and approval still require provider integration and acceptance. Real AI image generation requires a customer's OpenAI key with image-model access and provider billing. Browser and API test fixtures use simulated provider results.
