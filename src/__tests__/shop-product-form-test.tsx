import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import ProductForm from '@/app/shop/edit';
import { ApiError } from '@/lib/api';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockDelete = jest.fn();
const mockBack = jest.fn();
const mockPickImages = jest.fn();
const mockPickVideo = jest.fn();
const mockPickFile = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock('@/lib/session', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
}));

jest.mock('@/lib/shop-media', () => ({
  pickImages: (...args: unknown[]) => mockPickImages(...args),
  pickVideo: () => mockPickVideo(),
  pickProductFile: (...args: unknown[]) => mockPickFile(...args),
  // Any Blob stands in for Expo's File read from disk.
  blobOf: () => new Blob(['file contents']),
}));

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  router: { back: (...args: unknown[]) => mockBack(...args) },
  Stack: { Screen: () => null },
}));

const picked = (name: string, type = 'image/jpeg') => ({ uri: `file:///${name}`, name, type, size: 1000 });

const product = (extra: object = {}) => ({
  id: 1,
  title: 'Signed Poster',
  short_description: 'A2, signed',
  description: null,
  type: 'physical',
  price_credits: 120,
  inventory_count: 4,
  is_active: true,
  allow_download: false,
  sales_count: 0,
  cover_image_url: 'http://nalar.test/cover.jpg',
  video_url: null,
  images: [{ id: 70, url: 'http://nalar.test/one.jpg' }],
  assets: [],
  ...extra,
});

const shop = (products: object[] = []) => ({
  data: { products, orders: [], earnings: { credit_value_lsl: 3, platform_fee_percentage: 10 } },
});

// What a FormData would send, as a plain object; a file shows as the name it is sent under.
const sent = (call: unknown[]) =>
  Object.fromEntries(
    [...(call[1] as FormData).entries()].map(([key, value]) => [
      key,
      typeof value === 'string' ? value : { file: (value as File).name },
    ]),
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockGet.mockResolvedValue(shop([product()]));
});

describe('a new product', () => {
  test('a physical product is listed with its stock, cover and the earnings estimate', async () => {
    mockPickImages.mockResolvedValue({ files: [picked('cover.jpg')] });
    mockPost.mockResolvedValue({ data: { id: 9 } });

    await render(<ProductForm />);

    expect(await screen.findByText('New product')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Title'), 'Tote bag');
    await fireEvent.changeText(screen.getByLabelText('Price (credits)'), '10');
    expect(screen.getByText('Estimated earnings: M27.00 per sale')).toBeTruthy();

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Track stock' }));
    await fireEvent.changeText(screen.getByLabelText('In stock'), '5');
    await fireEvent.press(screen.getByRole('button', { name: 'Choose cover image' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save product' }));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockPost.mock.calls[0][0]).toBe('/api/v1/shop/products');
    expect(sent(mockPost.mock.calls[0])).toEqual({
      title: 'Tote bag',
      type: 'physical',
      price_credits: '10',
      inventory_count: '5',
      allow_download: '0',
      is_active: '1',
      cover_image: { file: 'cover.jpg' },
    });
  });

  test('without stock tracking the count is left out, which the server reads as unlimited', async () => {
    mockPost.mockResolvedValue({ data: { id: 9 } });

    await render(<ProductForm />);
    await fireEvent.changeText(await screen.findByLabelText('Title'), 'Tote bag');
    expect(screen.getByText('Unlimited, buyers can always order this.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save product' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalled());
    expect(sent(mockPost.mock.calls[0])).not.toHaveProperty('inventory_count');
  });

  test('will not list a tracked product with nothing in stock', async () => {
    await render(<ProductForm />);
    await fireEvent.changeText(await screen.findByLabelText('Title'), 'Tote bag');
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Track stock' }));
    await fireEvent.changeText(screen.getByLabelText('In stock'), '0');
    await fireEvent.press(screen.getByRole('button', { name: 'Save product' }));

    expect(
      await screen.findByText(
        'Add at least 1 in stock before listing this product, or turn stock tracking off for unlimited.',
      ),
    ).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('a digital product needs its file before it can be saved', async () => {
    await render(<ProductForm />);
    await fireEvent.changeText(await screen.findByLabelText('Title'), 'Workbook');
    await fireEvent.press(screen.getByRole('button', { name: 'Digital' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save product' }));

    expect(await screen.findByText('Choose a PDF or audio file for this digital product.')).toBeTruthy();
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('a digital product is saved as a draft, gets its file, then is published, as on the web', async () => {
    mockPickFile.mockResolvedValue({ files: [picked('workbook.pdf', 'application/pdf')] });
    mockPickImages.mockResolvedValue({ files: [picked('page.jpg')] });
    mockPost.mockImplementation(async (path: string) =>
      path.endsWith('/assets')
        ? { data: { id: 'a1', kind: 'pdf', original_filename: 'workbook.pdf' } }
        : { data: { id: 9 } },
    );

    await render(<ProductForm />);
    await fireEvent.changeText(await screen.findByLabelText('Title'), 'Workbook');
    await fireEvent.press(screen.getByRole('button', { name: 'Digital' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Let buyers download this file' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Add PDF' }));
    expect(await screen.findByText('PDF · workbook.pdf')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Add images' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save product' }));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    const [create, file, publish, image] = mockPost.mock.calls;
    expect(sent(create)).toMatchObject({ type: 'digital', is_active: '0', allow_download: '1' });
    expect(file[0]).toBe('/api/v1/shop/products/9/assets');
    expect(sent(file)).toEqual({ kind: 'pdf', file: { file: 'workbook.pdf' } });
    expect(publish[0]).toBe('/api/v1/shop/products/9');
    expect(sent(publish)).toMatchObject({ _method: 'PATCH', is_active: '1' });
    expect(image[0]).toBe('/api/v1/shop/products/9/images');
    expect(mockPickFile).toHaveBeenCalledWith('pdf');
  });

  test('when the file fails to upload the product stays a draft and the form carries on as its editor', async () => {
    mockPickFile.mockResolvedValue({ files: [picked('workbook.pdf', 'application/pdf')] });
    mockPost.mockImplementation(async (path: string) => {
      if (path.endsWith('/assets')) throw new ApiError(422, 'A PDF product file must be a PDF.');
      return { data: { id: 9 } };
    });
    mockGet
      .mockResolvedValueOnce(shop([]))
      .mockResolvedValueOnce(shop([product({ id: 9, title: 'Workbook', type: 'digital', is_active: false })]));

    await render(<ProductForm />);
    await fireEvent.changeText(await screen.findByLabelText('Title'), 'Workbook');
    await fireEvent.press(screen.getByRole('button', { name: 'Digital' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Add PDF' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save product' }));

    expect(
      await screen.findByText(
        'A PDF product file must be a PDF. Your product was saved as a draft. Add the file again to finish it.',
      ),
    ).toBeTruthy();
    expect(await screen.findByText('Edit product')).toBeTruthy();
    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(mockBack).not.toHaveBeenCalled();
  });

  test('choosing another cover clears what the server said about the last one', async () => {
    mockPickImages.mockResolvedValue({ files: [picked('cover.jpg')] });
    mockPost.mockRejectedValue(
      new ApiError(422, 'The cover image field must be an image.', {
        cover_image: 'The cover image field must be an image.',
      }),
    );

    await render(<ProductForm />);
    await fireEvent.changeText(await screen.findByLabelText('Title'), 'Tote bag');
    await fireEvent.press(screen.getByRole('button', { name: 'Choose cover image' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save product' }));
    expect(await screen.findAllByText('The cover image field must be an image.')).toHaveLength(2);

    await fireEvent.press(screen.getByRole('button', { name: 'Choose cover image' }));

    await waitFor(() => expect(screen.queryAllByText('The cover image field must be an image.')).toHaveLength(0));
  });

  test('a picker that turns a file down says why', async () => {
    mockPickVideo.mockResolvedValue({ error: 'Videos must be 100 MB or smaller.' });

    await render(<ProductForm />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose video' }));

    expect(await screen.findByText('Videos must be 100 MB or smaller.')).toBeTruthy();
  });
});

describe('editing a product', () => {
  beforeEach(() => {
    mockParams = { id: '1' };
  });

  test('opens filled in and saves as an update', async () => {
    mockPost.mockResolvedValue({ data: product() });

    await render(<ProductForm />);

    expect(await screen.findByText('Edit product')).toBeTruthy();
    expect(screen.getByLabelText('Title').props.value).toBe('Signed Poster');
    expect(screen.getByLabelText('In stock').props.value).toBe('4');
    await fireEvent.changeText(screen.getByLabelText('Price (credits)'), '150');
    await fireEvent.press(screen.getByRole('button', { name: 'Save product' }));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockPost.mock.calls[0][0]).toBe('/api/v1/shop/products/1');
    expect(sent(mockPost.mock.calls[0])).toMatchObject({
      _method: 'PATCH',
      title: 'Signed Poster',
      short_description: 'A2, signed',
      price_credits: '150',
      inventory_count: '4',
    });
    expect(sent(mockPost.mock.calls[0])).not.toHaveProperty('cover_image');
  });

  test('shows the server’s word on a field that is wrong', async () => {
    mockPost.mockRejectedValue(
      new ApiError(422, 'The title field is required.', { title: 'The title field is required.' }),
    );

    await render(<ProductForm />);
    await fireEvent.changeText(await screen.findByLabelText('Title'), '');
    await fireEvent.press(screen.getByRole('button', { name: 'Save product' }));

    expect((await screen.findAllByText('The title field is required.')).length).toBeGreaterThan(0);
    expect(mockBack).not.toHaveBeenCalled();
  });

  test('gallery images go up and come off straight away', async () => {
    mockPickImages.mockResolvedValue({ files: [picked('two.jpg')] });
    mockPost.mockResolvedValue({ data: { id: 71, url: 'http://nalar.test/two.jpg' } });
    mockDelete.mockResolvedValue({ message: 'Image removed.' });

    await render(<ProductForm />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Add images' }));

    await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/api/v1/shop/products/1/images', expect.anything()));
    expect(await screen.findByRole('button', { name: 'Remove image 2' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Remove image 1' }));
    expect(mockDelete).toHaveBeenCalledWith('/api/v1/shop/products/1/images/70');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove image 2' })).toBeNull());
  });

  test('a file that has been bought cannot be removed, and says so', async () => {
    mockGet.mockResolvedValue(
      shop([
        product({
          type: 'digital',
          inventory_count: null,
          assets: [{ id: 'a1', kind: 'pdf', original_filename: 'workbook.pdf' }],
        }),
      ]),
    );
    mockDelete.mockRejectedValue(
      new ApiError(422, 'This file has already been purchased and cannot be removed. Upload a new version instead.'),
    );

    await render(<ProductForm />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove workbook.pdf' }));

    expect(mockDelete).toHaveBeenCalledWith('/api/v1/shop/products/1/assets/a1');
    expect(
      await screen.findByText(
        'This file has already been purchased and cannot be removed. Upload a new version instead.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('PDF · workbook.pdf')).toBeTruthy();
  });

  test('says so when the product is not one of mine', async () => {
    mockParams = { id: '404' };

    await render(<ProductForm />);

    expect(await screen.findByText('We couldn’t find that product in your shop.')).toBeTruthy();
  });
});
