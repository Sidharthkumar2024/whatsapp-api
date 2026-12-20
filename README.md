# Nexadly tours and personal navigation

Incremental overlay on the running bd0d407e release only. Never deploy this sparse source by itself or merge it into main. For the runtime, verify each before and after SHA-256 in tour-files.json, then copy the listed paths to a new copy of that release. A null before hash requires a new file. The older preimages.json belongs to a previous deployment.

Build only web with the existing production profile. Keep the API, worker and data volumes intact. No new DB migration or external provider settings are needed. Roll back by reapplying the prior API and web image pins and restoring the previous current link.

The menu stores page order and visibility in this browser by tenant, user and role. Frequency counts are opt-in. Permissions still come from the authenticated application. The film player loads one walkthrough at a time. Regenerate the example videos using Python, Pillow and imageio-ffmpeg with scripts/render-guides.py and the corporate tours folder as the first argument.
