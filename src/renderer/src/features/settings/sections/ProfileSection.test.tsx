import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { sectionViews } from '../components/section-views';
import { setupSection } from './settings-test';

const Profile = sectionViews.profile;
const png = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  ),
  (c) => c.charCodeAt(0),
);
describe('Local profile (L26 §5.3)', () => {
  it('submits only the edited fields and clears email explicitly', async () => {
    const h = await setupSection();
    await h.client.profile.update({ email: 'example@example.test' });
    h.show(<Profile />);
    const name = await screen.findByLabelText('Display name');
    fireEvent.change(name, { target: { value: '  Lúcia Silva ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    await screen.findByDisplayValue('Lúcia Silva');
    expect(h.callsTo('profile.update').at(-1)?.input).not.toHaveProperty('email');
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    await waitFor(async () => expect((await h.client.profile.get({})).email).toBeNull());
  });
  it('uses a native one-use grant and clears the current avatar (L26 AC 26)', async () => {
    const h = await setupSection({ target: 'desktop' });
    h.core.state.files.offer({ name: 'photo.png', bytes: png });
    h.show(<Profile />);
    fireEvent.click(await screen.findByRole('button', { name: 'Choose photo' }));
    const clear = await screen.findByRole('button', { name: 'Remove photo' });
    expect(h.callsTo('uploads.fromPaths')).toHaveLength(1);
    expect(h.callsTo('profile.setAvatar')[0]?.input).toMatchObject({
      uploadId: expect.any(String),
    });
    fireEvent.click(clear);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Remove photo' })).not.toBeInTheDocument(),
    );
    expect(h.callsTo('profile.clearAvatar')).toHaveLength(1);
  });
  it('releases a rejected browser receipt and keeps the chooser usable in Portuguese', async () => {
    const h = await setupSection({}, 'pt-BR');
    h.show(<Profile />);
    const input = await screen.findByLabelText('Enviar foto');
    fireEvent.change(input, { target: { files: [new File(['text'], 'photo.png')] } });
    await screen.findByRole('alert');
    await waitFor(() => expect(h.callsTo('uploads.cancel')).toHaveLength(1));
    expect(screen.getByRole('button', { name: 'Escolher foto' })).toBeEnabled();
    expect((await h.client.profile.get({})).avatarUrl).toBeUndefined();
  });
});
