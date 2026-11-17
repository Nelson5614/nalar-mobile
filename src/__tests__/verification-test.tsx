import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import Verification from '@/app/verification';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPickImages = jest.fn();
const mockSnapPhoto = jest.fn();

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

jest.mock('@/lib/shop-media', () => ({
  pickImages: (...args: unknown[]) => mockPickImages(...args),
  snapPhoto: () => mockSnapPhoto(),
  // Any Blob stands in for Expo's File read from disk.
  blobOf: () => new Blob(['photo']),
}));

jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }));

const status = (extra: object = {}) => ({
  data: {
    is_verified: false,
    document_types: ['national_id', 'passport', 'drivers_license'],
    submission: null,
    ...extra,
  },
});

const photo = (name: string) => ({ files: [{ uri: `file:///${name}`, name, type: 'image/jpeg', size: 10 }] });

const sent = (form: FormData) => {
  const fields: Record<string, unknown[]> = {};
  for (const [key, value] of (form as any).entries()) (fields[key] ??= []).push(value);
  return fields;
};

beforeEach(() => jest.clearAllMocks());

// The web's Identity verification page (Pages/Kyc/Verify.vue).
describe('Get Verified', () => {
  test('a verified creator is told so', async () => {
    mockGet.mockResolvedValue(status({ is_verified: true }));
    await render(<Verification />);

    expect(await screen.findByText('You’re verified')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Submit for verification' })).toBeNull();
  });

  test('a request under review says so and offers no second form', async () => {
    mockGet.mockResolvedValue(status({ submission: { status: 'pending', rejection_reason: null } }));
    await render(<Verification />);

    expect(await screen.findByText('Under review')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Submit for verification' })).toBeNull();
  });

  test('a rejected request shows the reviewer’s reason above the form', async () => {
    mockGet.mockResolvedValue(status({ submission: { status: 'rejected', rejection_reason: 'The photo is blurry' } }));
    await render(<Verification />);

    expect(
      await screen.findByText(
        'Your previous submission was rejected: The photo is blurry. Please correct and resubmit.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit for verification' })).toBeTruthy();
  });

  test('sends the details and both photos, then shows the request under review', async () => {
    mockGet.mockResolvedValue(status());
    mockPickImages.mockResolvedValue(photo('id.jpg'));
    mockSnapPhoto.mockResolvedValue(photo('selfie.jpg'));
    mockPost.mockResolvedValue({
      message: 'Your verification request was submitted for review.',
      data: status({ submission: { status: 'pending', rejection_reason: null } }).data,
    });
    await render(<Verification />);

    await fireEvent.changeText(await screen.findByLabelText('Full legal name'), 'Sarah Mokoena');
    await fireEvent.press(screen.getByRole('button', { name: 'Passport' }));
    await fireEvent.changeText(screen.getByLabelText('Document number'), 'RA0099887');
    await fireEvent.press(screen.getByRole('button', { name: 'Choose document photo' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Take selfie' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Submit for verification' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
    const [path, form] = mockPost.mock.calls[0];
    expect(path).toBe('/api/v1/kyc');
    expect(sent(form)).toMatchObject({
      legal_name: ['Sarah Mokoena'],
      document_type: ['passport'],
      document_number: ['RA0099887'],
    });
    expect(sent(form).document).toHaveLength(1);
    expect(sent(form).selfie).toHaveLength(1);
    expect(await screen.findByText('Under review')).toBeTruthy();
    expect(screen.getByText('Your verification request was submitted for review.')).toBeTruthy();
  });

  test('asks for both photos before sending anything', async () => {
    mockGet.mockResolvedValue(status());
    await render(<Verification />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Submit for verification' }));

    expect(screen.getByText('Add a photo of your document and a selfie holding it.')).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('shows the server’s reason when the request is turned down', async () => {
    mockGet.mockResolvedValue(status());
    mockPickImages.mockResolvedValue(photo('id.jpg'));
    mockSnapPhoto.mockResolvedValue(photo('selfie.jpg'));
    mockPost.mockRejectedValue(
      new ApiError(422, 'The given data was invalid.', { document_number: 'The document number field is required.' }),
    );
    await render(<Verification />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Choose document photo' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Take selfie' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Submit for verification' }));

    expect(await screen.findByText('The document number field is required.')).toBeTruthy();
  });

  test('says plainly when verification is switched off', async () => {
    mockGet.mockRejectedValue(new ApiError(404, ''));
    await render(<Verification />);

    expect(await screen.findByText('Identity verification is currently unavailable.')).toBeTruthy();
  });
});
