import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { LoadingScreen } from '@/components/LoadingScreen';

describe('LoadingScreen', () => {
  it('renders the branded loading state with the requested label', () => {
    const { getByRole, getByText } = render(<LoadingScreen label="Syncing markets" />);
    expect(getByRole('status')).toBeTruthy();
    expect(getByText('ELYSIUM')).toBeTruthy();
    expect(getByText(/Syncing markets/)).toBeTruthy();
  });
});
