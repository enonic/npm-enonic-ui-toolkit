// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FieldError } from './field-error';

afterEach(cleanup);

describe('FieldError', () => {
  it('renders the description and native div props without a live region', () => {
    const { rerender } = render(
      <FieldError id="error" aria-label="Title validation" message="Required" />,
    );
    expect(document.getElementById('error')?.textContent).toBe('Required');
    expect(document.getElementById('error')?.getAttribute('aria-label')).toBe('Title validation');
    expect(document.querySelector('[aria-live]')).toBeNull();
    rerender(<FieldError id="error" />);
    expect(document.getElementById('error')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('resolves validation results and preserves dismissal', () => {
    const dismiss = vi.fn();
    render(
      <FieldError
        error={{ message: 'Translation failed' }}
        onDismiss={dismiss}
        dismissLabel="Dismiss"
      />,
    );
    expect(screen.getByText('Translation failed')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(dismiss).toHaveBeenCalledOnce();
  });
});
