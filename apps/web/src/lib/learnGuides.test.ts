import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LEARN_CATEGORIES, LEARN_GUIDES } from "../../app/learn/guides";
import { LESSON_VIDEOS } from "../../app/learn/lessonVideos";

describe("Learn content integrity", () => {
  it("keeps category, related-guide and step references valid", () => {
    const ids = new Set(LEARN_GUIDES.map((guide) => guide.id));
    expect(ids.size).toBe(LEARN_GUIDES.length);
    for (const category of LEARN_CATEGORIES) for (const id of category.guideIds) expect(ids.has(id), `${category.id}: ${id}`).toBe(true);
    for (const guide of LEARN_GUIDES) {
      expect(guide.details?.prerequisites?.length, guide.id).toBeGreaterThan(0);
      expect(guide.details?.stepTitles?.length, guide.id).toBe(guide.steps.length);
      for (const id of guide.details?.relatedGuideIds ?? []) expect(ids.has(id), `${guide.id}: ${id}`).toBe(true);
      for (const visual of guide.details?.visuals ?? []) {
        expect(visual.afterStep).toBeGreaterThan(0);
        expect(visual.afterStep).toBeLessThanOrEqual(guide.steps.length);
        const asset = fileURLToPath(new URL(`../../public${visual.src}`, import.meta.url));
        expect(existsSync(asset), visual.src).toBe(true);
      }
    }
  });

  it("gives every film a guide, captions and a poster", () => {
    expect(LESSON_VIDEOS.length).toBeGreaterThanOrEqual(32);
    expect(new Set(LESSON_VIDEOS.map(({ id }) => id)).size).toBe(LESSON_VIDEOS.length);
    expect(new Set(LESSON_VIDEOS.map(({ guideId }) => guideId)).size).toBe(LESSON_VIDEOS.length);
    for (const film of LESSON_VIDEOS) {
      expect(LEARN_GUIDES.some(({ id }) => id === film.guideId), film.id).toBe(true);
      expect(film.seconds, film.id).toBeGreaterThan(15);
      for (const kind of ["mp4", "vtt", "jpg"]) expect(existsSync(fileURLToPath(new URL(`../../public/demos/learn/${film.id}.${kind}`, import.meta.url))), `${film.id}.${kind}`).toBe(true);
    }
  });

  it("links every guide to a page that exists", () => {
    for (const guide of LEARN_GUIDES) for (const link of guide.links) {
      const pathname = new URL(link.href, "https://workspace.example.test").pathname;
      const page = ["", "/(auth)"].some((group) => existsSync(fileURLToPath(new URL(`../../app${group}${pathname}/page.tsx`, import.meta.url))));
      expect(page, `${guide.id}: ${link.href}`).toBe(true);
    }
  });

  it("keeps new channel guides linked to real workspace pages and searchable categories", () => {
    const channelIds = ["meta-whatsapp-connect", "sms-marketing", "email-marketing", "instagram-dm-chatbots", "social-publishing", "youtube-publishing", "youtube-comment-replies", "youtube-live-chat"];
    for (const id of channelIds) {
      const guide = LEARN_GUIDES.find(item => item.id === id)!;
      expect(guide, id).toBeDefined();
      expect(guide.tutorial, id).toBe(true);
      expect(LEARN_CATEGORIES.some(category => category.guideIds.some(guideId => guideId === id)), id).toBe(true);
      expect(guide.details?.availability, id).toBeDefined();
      for (const link of guide.links) {
        const pathname = new URL(link.href, "https://workspace.example.test").pathname;
        expect(existsSync(fileURLToPath(new URL(`../../app${pathname}/page.tsx`, import.meta.url))), `${id}: ${link.href}`).toBe(true);
      }
    }
  });

  it("keeps provider activation, public posts and uncertain results distinct across new workflows", () => {
    const content = (id: string) => { const guide = LEARN_GUIDES.find(item => item.id === id)!; return [guide.steps.join(" "), guide.details?.availability?.description].join(" "); };
    expect(content("sms-marketing")).toMatch(/SENT means gateway acceptance/);
    expect(content("sms-marketing")).toContain("UNKNOWN");
    expect(content("sms-marketing")).toContain("Twilio native");
    expect(content("sms-marketing")).toContain("Twilio Account SID");
    expect(content("sms-marketing")).toContain("proxy behavior");
    expect(content("sms-marketing")).toContain("not automatically converted");
    expect(content("sms-marketing")).toContain("credentials stay masked");
    expect(content("sms-marketing")).toContain("GSM-7 extension");
    expect(content("email-marketing")).toContain("email-only unsubscribe");
    expect(content("email-marketing")).toContain("campaign draft remains possible");
    expect(content("email-marketing")).toContain("not inbox delivery");
    expect(content("instagram-dm-chatbots")).toContain("inactive, unpublished");
    expect(content("instagram-dm-chatbots")).toContain("24-hour");
    expect(content("instagram-dm-chatbots")).toContain("All workspace chatbots");
    expect(content("youtube-publishing")).toContain("16 MB");
    expect(content("youtube-publishing")).toContain("no separate Shorts upload endpoint");
    expect(content("youtube-comment-replies")).toContain("YOUTUBE_COMMENT_REPLIES_ENABLED");
    expect(content("youtube-live-chat")).toContain("YOUTUBE_LIVE_CHAT_ENABLED");
    for (const id of ["youtube-comment-replies", "youtube-live-chat"]) {
      expect(content(id), id).toContain("off by default");
      expect(content(id), id).toContain("Social Publishing");
      expect(content(id), id).toContain("UNKNOWN");
      expect(content(id), id).toMatch(/not.*AI|no AI/i);
    }
  });

  it("distinguishes activated browser and Android foreground calling from simulated or unverified delivery", () => {
    const guide = LEARN_GUIDES.find((item) => item.id === "whatsapp-calling")!;
    const availability = guide.details?.availability?.description ?? "";
    expect(availability).toContain("off by default");
    expect(availability).toContain("native Android foreground preview");
    expect(availability).toContain("Live Meta call delivery and audio have not been verified");
    expect(availability).toContain("physical-device Android acceptance is still required");
    expect(availability).toContain("background, locked-phone and killed-app calling are not supported");
    expect(availability).toContain("iPhone native calling and signing/distribution remain separate");
    expect(guide.steps).toHaveLength(9);
    expect(guide.steps[1]).toContain("Check calling status");
    expect(guide.steps[5]).toContain("server confirms Meta’s acceptance");
    expect(guide.steps[5]).toContain("Hang up stops local audio immediately");
    expect(guide.steps[6]).toContain("only if the customer allows calls");
    expect(guide.steps[7]).toContain("latest 50 visible calls plus up to 10 of your ongoing calls");
    expect(guide.steps[7]).toContain("not a full date-range report, export or recording");
    expect(guide.steps[8]).toContain("The demo uses no audio or WhatsApp connection.");
    expect(guide.details?.roles).toEqual(["Business administrator", "Team lead", "Agent"]);
    expect(guide.details?.visuals).toHaveLength(3);
    expect(guide.details?.visuals?.[1].caption).toContain("simulated Meta responses");
    expect(guide.details?.visuals?.[2].afterStep).toBe(9);
    expect(guide.links[0].href).toBe("/whatsapp-numbers");
  });

  it("documents saved policy boundaries, personal notifications and pending provider recovery", () => {
    const guide = LEARN_GUIDES.find((item) => item.id === "whatsapp-calling")!;
    expect(guide.steps[2]).toContain("two non-overlapping same-day ranges per day");
    expect(guide.steps[2]).toContain("up to 20 local closed dates");
    expect(guide.steps[2]).toContain("existing Meta holiday-hour overrides are preserved");
    expect(guide.steps[3]).toContain("routing never grants access");
    expect(guide.steps[4]).toContain("Enable ringtone in this tab");
    expect(guide.steps[4]).toContain("separate from microphone permission");
    const troubleshooting = guide.details?.troubleshooting?.map((item) => item.resolution).join(" ") ?? "";
    expect(troubleshooting).toContain("New saves stay disabled until the outcome is resolved");
    expect(troubleshooting).toContain("local time zone still applies to closed dates");
    expect(guide.details?.relatedGuideIds).toEqual(expect.arrayContaining(["numbers", "team", "mobile", "greetings-and-away"]));
  });
});
