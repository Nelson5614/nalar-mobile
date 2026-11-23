import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { PanelSheet } from '@/components/panel-sheet';
import { ApiError } from '@/lib/api';

const mockPost = jest.fn();

jest.mock('@/lib/session', () => ({
  api: { post: (...args: unknown[]) => mockPost(...args) },
}));

const person = (id: number, name: string, extra: object = {}) => ({
  id,
  status: 'requested',
  muted: false,
  user: { id: 100 + id, name, profile_photo_url: null },
  ...extra,
});

const panel = (extra: object = {}) => ({
  open: true,
  available: true,
  max_guests: 3,
  requests: [person(1, 'Lineo Fan')],
  members: [person(2, 'Thabo Guest', { status: 'accepted' })],
  ...extra,
});

const base = '/api/v1/creator/streams/41/panel';

async function confirmWith(button: string) {
  const calls = (Alert.alert as jest.Mock).mock.calls;
  const buttons = calls[calls.length - 1][2] as { text: string; onPress?: () => void }[];
  await act(async () => buttons.find((b) => b.text === button)?.onPress?.());
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockPost.mockResolvedValue({});
});

function renderSheet(extra: object = {}, onChange = jest.fn()) {
  return render(<PanelSheet visible streamId={41} panel={panel(extra)} onChange={onChange} onClose={jest.fn()} />);
}

describe('<PanelSheet />', () => {
  test('shows who is asking and who is on the panel, with the seats left', async () => {
    await renderSheet();

    expect(screen.getByText('Asking to join')).toBeTruthy();
    expect(screen.getByText('Lineo Fan')).toBeTruthy();
    expect(screen.getByText('On the panel · 1 of 3')).toBeTruthy();
    expect(screen.getByText('Thabo Guest')).toBeTruthy();
  });

  test('accepting and declining a request', async () => {
    const onChange = jest.fn();
    await renderSheet({}, onChange);

    await fireEvent.press(screen.getByRole('button', { name: 'Accept Lineo Fan' }));
    expect(mockPost).toHaveBeenCalledWith(`${base}/guests/1/accept`);
    await fireEvent.press(screen.getByRole('button', { name: 'Decline Lineo Fan' }));
    expect(mockPost).toHaveBeenCalledWith(`${base}/guests/1/decline`);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  test('muting and unmuting someone on the panel', async () => {
    await renderSheet();
    await fireEvent.press(screen.getByRole('button', { name: 'Mute Thabo Guest' }));
    expect(mockPost).toHaveBeenCalledWith(`${base}/guests/2/mute`, { muted: true });

    await renderSheet({ members: [person(2, 'Thabo Guest', { status: 'accepted', muted: true })] });
    await fireEvent.press(screen.getByRole('button', { name: 'Unmute Thabo Guest' }));
    expect(mockPost).toHaveBeenCalledWith(`${base}/guests/2/mute`, { muted: false });
  });

  test('removing someone asks first', async () => {
    await renderSheet();

    await fireEvent.press(screen.getByRole('button', { name: 'Remove Thabo Guest' }));
    expect(mockPost).not.toHaveBeenCalled();
    await confirmWith('Remove');

    expect(mockPost).toHaveBeenCalledWith(`${base}/guests/2/remove`);
  });

  test('closing the panel asks first, and a closed panel can be reopened', async () => {
    await renderSheet();
    await fireEvent.press(screen.getByRole('button', { name: 'Close the panel' }));
    await confirmWith('Close panel');
    expect(mockPost).toHaveBeenCalledWith(`${base}/close`);

    await renderSheet({ open: false, requests: [], members: [] });
    expect(screen.getByText('The panel is closed. Viewers can’t ask to join.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Open the panel' }));
    expect(mockPost).toHaveBeenCalledWith(`${base}/open`);
  });

  test('a refusal shows the server’s reason', async () => {
    mockPost.mockRejectedValue(new ApiError(409, 'The panel is full. Remove someone to make room.'));
    await renderSheet();

    await fireEvent.press(screen.getByRole('button', { name: 'Accept Lineo Fan' }));

    expect(await screen.findByText('The panel is full. Remove someone to make room.')).toBeTruthy();
  });

  test('with nobody asking, it says so', async () => {
    await renderSheet({ requests: [], members: [] });

    expect(screen.getByText('Nobody has asked to join yet.')).toBeTruthy();
  });
});
