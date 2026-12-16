import * as z from 'zod';
import { identifier, label } from './identity';
import { operation, slug } from './operation';
import type { Client } from './request';

const token = z.string().min(1).max(2048).optional();
const meeting = z.object({ id: identifier, topic: label.optional() });
function zoomList(kind: 'meetings' | 'recordings') {
  return operation(
    z.strictObject({ user: slug, next_page_token: token }),
    z.object({ meetings: z.array(meeting), next_page_token: z.string().max(2048).optional() }),
    async (c, a) => {
      const query = a.next_page_token
        ? '?' + new URLSearchParams({ next_page_token: a.next_page_token })
        : '';
      return (await c.json('/v2/users/' + a.user + '/' + kind + query)).data;
    },
  );
}
export const zoomTools = {
  list_meetings: zoomList('meetings'),
  list_recordings: zoomList('recordings'),
};
export const discordTools = {
  read_messages: operation(
    z.strictObject({ channel: z.string().regex(/^\d{1,20}$/) }),
    z.array(z.object({ id: identifier, content: z.string().max(8192) })),
    async (c, a) => (await c.json('/api/v10/channels/' + a.channel + '/messages')).data,
  ),
};
const event = z.object({
  id: label,
  status: label,
  summary: label.optional(),
  updated: label.optional(),
});
const range = z
  .strictObject({
    calendar: slug,
    timeMin: z.iso.datetime(),
    timeMax: z.iso.datetime(),
    pageToken: token,
  })
  .refine((a) => Date.parse(a.timeMin) < Date.parse(a.timeMax));
export const calendarTools = {
  list_events: operation(
    range,
    z.object({ items: z.array(event), nextPageToken: token }),
    async (c, a) => {
      const query = new URLSearchParams({
        timeMin: a.timeMin,
        timeMax: a.timeMax,
        ...(a.pageToken ? { pageToken: a.pageToken } : {}),
      });
      return (await c.json('/calendar/v3/calendars/' + a.calendar + '/events?' + query)).data;
    },
  ),
};
const playlist = z.object({
  id: label,
  snippet: z.object({ resourceId: z.object({ videoId: label }), publishedAt: label.optional() }),
});
export const youtubeTools = {
  list_playlist_items: operation(
    z.strictObject({ playlistId: slug, pageToken: token }),
    z.object({ items: z.array(playlist), nextPageToken: token }),
    async (c: Client, a) => {
      const query = new URLSearchParams({
        part: 'snippet',
        playlistId: a.playlistId,
        maxResults: '50',
        ...(a.pageToken ? { pageToken: a.pageToken } : {}),
      });
      return (await c.json('/youtube/v3/playlistItems?' + query)).data;
    },
  ),
};
