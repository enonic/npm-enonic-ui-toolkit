import { createContext, type ReactElement, type ReactNode, useContext, useMemo } from 'react';

export type FormRenderContextValue = {
  enabled: boolean;
  /** The application whose schema renders, for its own input types. */
  applicationKey?: string;
  /**
   * Where a warning the form wants shown goes — that a deselected option's data is dropped on
   * save, for one. Nothing is shown without it.
   */
  notify?: (message: string) => void;
  /**
   * Whether a form-wide `all` visibility also reaches the occurrences added during the session.
   * Off by default: an application that saves an invalid form lets a new occurrence show the
   * errors of the touched fields only. One that refuses to save turns it on, so the refusal
   * shows its reasons.
   */
  revealFreshOccurrences?: boolean;
  /**
   * A value the application changes to say that what was added so far is no longer fresh: those
   * occurrences and checked options drop their own visibility and follow the form-wide one. An
   * application that saves an invalid form changes it on a save and shows `all`, which reveals
   * their errors too; what is added after the change is fresh again.
   */
  freshOccurrencesKey?: string | number;
};

const FormRenderContext = createContext<FormRenderContextValue | undefined>(undefined);

export type FormRenderProviderProps = FormRenderContextValue & {
  children?: ReactNode;
};

export const FormRenderProvider = ({
  enabled,
  applicationKey,
  notify,
  revealFreshOccurrences,
  freshOccurrencesKey,
  children,
}: FormRenderProviderProps): ReactElement => {
  const value = useMemo(
    () => ({ enabled, applicationKey, notify, revealFreshOccurrences, freshOccurrencesKey }),
    [enabled, applicationKey, notify, revealFreshOccurrences, freshOccurrencesKey],
  );
  return <FormRenderContext.Provider value={value}>{children}</FormRenderContext.Provider>;
};
FormRenderProvider.displayName = 'FormRenderProvider';

/** The form's settings when inside a `FormRenderProvider`; `undefined` when a hook is used outside one. */
export const useOptionalFormRender = (): FormRenderContextValue | undefined =>
  useContext(FormRenderContext);

export const useFormRender = (): FormRenderContextValue => {
  const context = useContext(FormRenderContext);
  if (context === undefined) {
    throw new Error('useFormRender must be used within a FormRenderProvider');
  }
  return context;
};
