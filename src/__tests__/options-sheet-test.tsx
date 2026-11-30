import { fireEvent, render, screen } from '@testing-library/react-native';

import { OptionsSheet } from '@/components/options-sheet';

const options = (onPin = jest.fn(), onRemove = jest.fn()) => [
  { text: 'Pin message', onPress: onPin },
  { text: 'Highlight message', onPress: jest.fn() },
  { text: 'Remove message', destructive: true, onPress: onRemove },
  { text: 'Ban from this chat', destructive: true, onPress: jest.fn() },
];

// Android's own dialog shows three buttons at most, so a menu of four or more
// lost its Cancel button and could not be closed.
describe('<OptionsSheet />', () => {
  test('shows every choice and a Cancel, however many there are', async () => {
    await render(<OptionsSheet visible title="Thabo Fan" message="rude" options={options()} onClose={jest.fn()} />);

    expect(screen.getByText('Thabo Fan')).toBeTruthy();
    expect(screen.getByText('rude')).toBeTruthy();
    for (const name of ['Pin message', 'Highlight message', 'Remove message', 'Ban from this chat', 'Cancel']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
  });

  test('a choice does its work and closes the sheet', async () => {
    const onPin = jest.fn();
    const onClose = jest.fn();
    await render(<OptionsSheet visible title="Thabo Fan" options={options(onPin)} onClose={onClose} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Pin message' }));

    expect(onPin).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  test('Cancel, the backdrop and the back button each close it without choosing', async () => {
    const onRemove = jest.fn();
    const onClose = jest.fn();
    await render(<OptionsSheet visible title="Thabo Fan" options={options(jest.fn(), onRemove)} onClose={onClose} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await fireEvent(screen.getByTestId('options-sheet'), 'requestClose');

    expect(onClose).toHaveBeenCalledTimes(3);
    expect(onRemove).not.toHaveBeenCalled();
  });

  test('hidden, it shows nothing', async () => {
    await render(<OptionsSheet visible={false} title="Thabo Fan" options={options()} onClose={jest.fn()} />);

    expect(screen.queryByText('Pin message')).toBeNull();
  });
});
