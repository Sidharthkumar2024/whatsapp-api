# Meta App Review: first submission (Messenger and Instagram inbox)

App: Nexadly Technologies (1881606356200723). Nothing here has been submitted.

## What we ask for first

Only what the shared inbox needs. Meta often rejects requests for permissions the videos do not show.

| Permission | API calls on 26 Dec | Still needed |
|---|---|---|
| `pages_messaging` | 1 | Video, text |
| `pages_show_list` | 1 | Video, text |
| `pages_read_engagement` | 1 | Video, text |
| `pages_manage_metadata` | 0 | One real call, video, text |
| `instagram_basic` | 0 | One real call, video, text |
| `instagram_manage_messages` | 0 | One real call, video, text |

Meta wants each call to be from the last 30 days. A new call can take about two days to show.

**Later submissions:** comments (`instagram_manage_comments`, `pages_read_user_content`, `pages_manage_engagement`), posts
(`pages_manage_posts`, `instagram_content_publish`), ads (`ads_management`, `ads_read`, `leads_retrieval`,
`business_management`), catalogue (`catalog_management`).

## Text for each permission

**pages_show_list**
> Nexadly is a shared inbox for businesses. When a business admin clicks "Connect Messenger now" or "Connect Instagram inbox now" in
> Connected channels, we use pages_show_list to list the Pages they manage, so they can pick the one whose messages should
> arrive in Nexadly. Without it, the admin could not choose a Page. We save only the Page they pick.

**pages_read_engagement**
> We use pages_read_engagement to read the name of the Page the admin picked and the professional Instagram account linked to
> it. This lets the admin confirm the right account before connecting, and shows the connected Page name in Connected channels.

**pages_manage_metadata**
> After the admin picks a Page, we use pages_manage_metadata to subscribe that Page to message webhooks. This is how a new
> customer message reaches the Nexadly inbox without delay. We do not change any other Page setting.

**pages_messaging**
> Customers write to the business on Messenger. We use pages_messaging to show those messages in the Nexadly inbox and to send
> the reply that a team member types there. Replies are sent only to people who wrote to the Page first.

**instagram_basic**
> We use instagram_basic to read the ID and username of the professional Instagram account linked to the chosen Page. The
> admin sees the username before connecting, and the team sees which account a conversation belongs to.

**instagram_manage_messages**
> Customers send direct messages to the business on Instagram. We use instagram_manage_messages to show those messages in the
> Nexadly inbox and to send the reply that a team member types there. Replies are sent only to people who wrote first.

## Videos

English screens, 1080p or better, window up to 1440 wide, no sound, short captions. They must show the real product and the
real Meta sign-in; a mock-up is not acceptable.

1. **Messenger:** sign in to Nexadly, open Connected channels, Connect Messenger now, Meta sign-in with every permission visible,
   pick the Page, "Messenger is connected". Send a message to the Page from another Facebook account, open it in the inbox,
   reply, and show the reply in Messenger.
2. **Instagram:** the same with Connect Instagram inbox now, and the reply shown in Instagram.

## Before recording

1. Super Admin, Platform settings, "Page and Instagram webhooks": Connect now.
2. Super Admin, the business account, Features: turn on "Messenger and Instagram early access".
3. The Facebook user who connects must have a role in the Meta app and full control of the Page. The owner is an administrator of both the app and the
   "Nexadly Technologies" Page.
4. An Instagram business or creator account must be linked to that Page.
5. A second Facebook and Instagram account to write from. It also needs a role in the app until Meta approves.

## Reviewer access

A separate review account with its own password, early access on, and no customer data. The owner creates the password and
enters it in Meta's form. Reviewer steps:

> 1. Go to https://whatsapp.nexadly.com/login and sign in with the details provided.
> 2. Open Connected channels.
> 3. Click Connect Messenger now, sign in to Facebook, approve access and pick your test Page.
> 4. Send a message to that Page from another account.
> 5. Open Inbox, select the conversation and reply. The reply appears in Messenger.
> 6. Repeat with Connect Instagram inbox now.

## Owner only

Meta sign-in and consent, the reviewer password, the data handling answers, and the final Submit.
