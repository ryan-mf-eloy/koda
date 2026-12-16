import type { MessageAttachment } from '@/domain';
import type { OutputOf } from '@/services';
type Profile = Pick<OutputOf<'providers.profile'>, 'input' | 'pdfLimits'>;
const MB = 1_000_000;
const maxPdfBytes = 32 * MB;
const maxPdfPages = 100;
const maxAudioBytes = 25 * MB;

/** Mirrors the Core's native PDF eligibility for the pre-send warning (L14 §5.4). */
export function nativePdf(
  file: Pick<MessageAttachment, 'mime' | 'pageCount' | 'sizeBytes'>,
  model: Profile,
) {
  return (
    file.mime === 'application/pdf' &&
    !!file.pageCount &&
    model.input.includes('pdf') &&
    file.pageCount <= Math.min(model.pdfLimits?.maxPages ?? maxPdfPages, maxPdfPages) &&
    file.sizeBytes <= Math.min(model.pdfLimits?.maxBytes ?? maxPdfBytes, maxPdfBytes)
  );
}

export function attachmentWarning(file: MessageAttachment, profile?: Profile) {
  const image = file.mime.startsWith('image/');
  const audio = file.mime.startsWith('audio/');
  const pdf = file.mime === 'application/pdf';
  if (!profile) return image || audio || pdf ? 'unknown' : undefined;
  if (image && !profile.input.includes('image')) return 'image';
  if (pdf && !nativePdf(file, profile)) return 'pdf';
  if (audio && (!profile.input.includes('audio') || file.sizeBytes > maxAudioBytes)) return 'audio';
  return undefined;
}
