import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { ErrorScreen } from '@/components/ErrorScreen';

describe('ErrorScreen', () => {
  it('shows the mapped message and code, and retries', () => {
    const onRetry = vi.fn();
    const error = Object.assign(new Error('Failed query: select 1'), { code: 'DATABASE_UNAVAILABLE' });
    const { getByText } = render(<ErrorScreen error={error} onRetry={onRetry} />);
    expect(getByText(/database is temporarily unavailable/i)).toBeTruthy();
    expect(getByText(/DATABASE_UNAVAILABLE/)).toBeTruthy();
    fireEvent.click(getByText('Try again'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('falls back to a generic message without leaking internals', () => {
    const { getByText, queryByText } = render(<ErrorScreen error={new Error('boom at /srv/app.ts:12')} onRetry={() => {}} />);
    expect(getByText(/Something went wrong/)).toBeTruthy();
    expect(queryByText(/\/srv\/app\.ts/)).toBeNull();
  });
});
