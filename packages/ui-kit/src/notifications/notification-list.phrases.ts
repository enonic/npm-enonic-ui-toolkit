/** The stack's own English, keyed `enonic.uiKit.notifications.<name>`; see `uiKitPhrases`. */
export const notificationListPhrases = {
  'enonic.uiKit.notifications.label': 'Notifications',
  'enonic.uiKit.notifications.pin': 'Pin notifications',
  'enonic.uiKit.notifications.unpin': 'Unpin notifications',
} as const;

export type NotificationListPhraseKey = keyof typeof notificationListPhrases;
