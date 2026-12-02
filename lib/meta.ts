/**
 * Free posting to your own Facebook Page and Instagram professional account through Meta's Graph API.
 * See the README for how to get the Page ID, Page access token and Instagram account ID.
 */

const VERSION = process.env.META_GRAPH_VERSION || "v23.0";
const GRAPH = `https://graph.facebook.com/${VERSION}`;
const GRAPH_VIDEO = `https://graph-video.facebook.com/${VERSION}`;

export function metaConfigured() {
  return {
    facebook: Boolean(process.env.META_PAGE_ID && process.env.META_PAGE_TOKEN),
    instagram: Boolean(process.env.META_PAGE_ID && process.env.META_PAGE_TOKEN && process.env.META_IG_USER_ID),
  };
}

const token = () => process.env.META_PAGE_TOKEN!;
const pageId = () => process.env.META_PAGE_ID!;
const igId = () => process.env.META_IG_USER_ID!;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function graph(url: string, init: RequestInit) {
  const res = await fetch(url, init);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    throw new Error(json.error?.message || `Meta API returned ${res.status}`);
  }
  return json;
}

function form(fields: Record<string, string | Blob>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
}

/** Facebook Page: photo or video, uploaded directly. */
export async function postToFacebook(file: Blob, isVideo: boolean, text: string) {
  if (isVideo) {
    return graph(`${GRAPH_VIDEO}/${pageId()}/videos`, {
      method: "POST",
      body: form({ access_token: token(), description: text, source: file }),
    });
  }
  return graph(`${GRAPH}/${pageId()}/photos`, {
    method: "POST",
    body: form({ access_token: token(), message: text, source: file }),
  });
}

/** Instagram: images need a public URL, so the image is first stored as an unpublished Page photo. */
async function hostImageOnFacebook(file: Blob): Promise<string> {
  const { id } = await graph(`${GRAPH}/${pageId()}/photos`, {
    method: "POST",
    body: form({ access_token: token(), published: "false", source: file }),
  });
  const photo = await graph(`${GRAPH}/${id}?fields=images&access_token=${token()}`, { method: "GET" });
  const best = (photo.images as { source: string; width: number }[]).sort((a, b) => b.width - a.width)[0];
  return best.source;
}

async function waitUntilReady(containerId: string) {
  for (let i = 0; i < 60; i++) {
    const s = await graph(`${GRAPH}/${containerId}?fields=status_code,status&access_token=${token()}`, {
      method: "GET",
    });
    if (s.status_code === "FINISHED") return;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") {
      throw new Error(`Instagram could not process the media: ${s.status || s.status_code}`);
    }
    await sleep(5000);
  }
  throw new Error("Instagram took too long to process the media.");
}

/** Instagram: an image post, or a video posted as a Reel (uploaded directly with resumable upload). */
export async function postToInstagram(file: Blob, isVideo: boolean, caption: string) {
  let containerId: string;
  if (isVideo) {
    const created = await graph(`${GRAPH}/${igId()}/media`, {
      method: "POST",
      body: form({ access_token: token(), media_type: "REELS", upload_type: "resumable", caption }),
    });
    containerId = created.id;
    const bytes = Buffer.from(await file.arrayBuffer());
    await graph(created.uri, {
      method: "POST",
      headers: { Authorization: `OAuth ${token()}`, offset: "0", file_size: String(bytes.length) },
      body: bytes,
    });
  } else {
    const imageUrl = await hostImageOnFacebook(file);
    const created = await graph(`${GRAPH}/${igId()}/media`, {
      method: "POST",
      body: form({ access_token: token(), image_url: imageUrl, caption }),
    });
    containerId = created.id;
  }
  await waitUntilReady(containerId);
  return graph(`${GRAPH}/${igId()}/media_publish`, {
    method: "POST",
    body: form({ access_token: token(), creation_id: containerId }),
  });
}
