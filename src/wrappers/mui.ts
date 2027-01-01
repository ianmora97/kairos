// A calendar with a Material UI toolbar and event dialog, in the colors of the MUI theme.
import type { CalendarController, EventDetails, EventDialogArg } from '@ianmora97/kairos';
import type Kairos from '@ianmora97/kairos';
import { KairosCalendar, useCalendarController, type KairosCalendarProps } from '@ianmora97/kairos/react';
import Box, { type BoxProps } from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonGroup from '@mui/material/ButtonGroup';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import { useTheme, type Theme } from '@mui/material/styles';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import * as React from 'react';

const h = React.createElement;
const VIEWS = ['dayGridMonth', 'timeGridWeek', 'listWeek'];

export type KairosMuiToolbarProps = Omit<BoxProps, 'children'> & {
  /** From `useCalendarController()`, and given to the calendar too. */
  controller: CalendarController;
  availableViews?: string[];
};

export function KairosMuiToolbar({ controller, availableViews = VIEWS, sx, ...box }: KairosMuiToolbarProps): React.ReactElement {
  const state = controller.getButtonState();
  const button = (name: 'prev' | 'next' | 'today', content?: string) =>
    h(
      Button,
      { 'aria-label': state[name]?.hint, disabled: state[name]?.isDisabled, onClick: () => controller[name]() },
      content ?? state[name]?.text,
    );
  return h(
    Box,
    { ...box, sx: [{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, p: 1.5 }, ...(Array.isArray(sx) ? sx : [sx])] },
    h(ButtonGroup, { size: 'small' }, button('prev', '\u2039'), button('next', '\u203a')),
    h(ButtonGroup, { size: 'small' }, button('today')),
    h(Typography, { variant: 'h6', variantMapping: { h6: 'h2' }, 'aria-live': 'polite', sx: { flexGrow: 1 } }, controller.view?.title),
    h(
      ToggleButtonGroup,
      {
        size: 'small',
        exclusive: true,
        value: controller.view?.type ?? null,
        onChange: (_: unknown, view: string | null) => view && controller.changeView(view),
      },
      availableViews.map((name) => h(ToggleButton, { key: name, value: name }, state[name]?.text ?? name)),
    ),
  );
}

export type KairosMuiCalendarProps = Omit<KairosCalendarProps, 'headerToolbar' | 'footerToolbar' | 'controller'> & {
  /** The views of the toolbar; the first is the initial one. */
  availableViews?: string[];
};

interface Shown {
  arg: EventDialogArg;
  details: EventDetails;
  open: boolean;
}

/** The core's variables from the theme, which may be CSS variables (`theme.vars`) or plain values. */
function themed(theme: Theme) {
  const { palette, shape } = ((theme as any).vars ?? theme) as Theme;
  const radius = typeof shape.borderRadius === 'number' ? `${shape.borderRadius}px` : shape.borderRadius;
  const mix = (amount: number) => `color-mix(in srgb, ${palette.text.primary} ${amount}%, ${palette.background.paper})`;
  return {
    // Repeated so that it outranks the built-in dark palette.
    '& .kairos.kairos.kairos.kairos:not(.kairos-printing)': {
      '--kairos-primary': palette.primary.main,
      '--kairos-on-primary': palette.primary.contrastText,
      '--kairos-bg': palette.background.paper,
      '--kairos-surface': mix(5),
      '--kairos-text': palette.text.primary,
      '--kairos-muted': palette.text.secondary,
      '--kairos-border': palette.divider,
      '--kairos-non-business': `color-mix(in srgb, ${palette.text.primary} 6%, transparent)`,
      '--kairos-now': palette.error.main,
      '--kairos-radius': radius,
      '--kairos-card-radius': radius,
      colorScheme: 'light',
      ...theme.applyStyles('dark', { colorScheme: 'dark' }),
      fontFamily: theme.typography.fontFamily,
    },
  };
}

/** `ref` is the Kairos instance. `className` and `style` go on the surrounding `Paper`. */
export const KairosMuiCalendar: React.ForwardRefExoticComponent<KairosMuiCalendarProps & React.RefAttributes<Kairos>> =
  React.forwardRef<Kairos, KairosMuiCalendarProps>(function KairosMuiCalendar(props, ref) {
    const { availableViews = VIEWS, className, style, eventDialog = true, eventDialogContent, ...options } = props;
    const controller = useCalendarController();
    const calendar = React.useRef<Kairos>(null);
    React.useImperativeHandle(ref, () => calendar.current!);
    const theme = useTheme();

    const [shown, setShown] = React.useState<Shown | null>(null);
    // A stable identity: a new `eventDialog` would redraw the calendar.
    const [show] = React.useState(() => (arg: EventDialogArg) => {
      const details = calendar.current?.getEventDetails(arg.event);
      if (details) setShown({ arg, details, open: true });
    });
    const close = () => setShown((now) => now && { ...now, open: false });

    // The core takes its direction from the option or the language; the toolbar follows it.
    const root = React.useRef<HTMLDivElement>(null);
    const [dir, setDir] = React.useState<string>();
    React.useEffect(() => setDir(root.current?.querySelector('.kairos')?.getAttribute('dir') ?? undefined));

    const details = shown?.details;
    return h(
      Paper,
      { ref: root, variant: 'outlined', className, style, dir, sx: [{ overflow: 'clip' }, themed] },
      h(KairosMuiToolbar, { controller, availableViews, sx: { borderBottom: 1, borderColor: 'divider' } }),
      h(KairosCalendar, {
        initialView: availableViews[0],
        borderless: true,
        ...options,
        ref: calendar,
        controller,
        headerToolbar: false,
        eventDialog: eventDialog === true ? show : eventDialog,
      }),
      shown &&
        details &&
        h(
          Dialog,
          {
            open: shown.open,
            onClose: close,
            dir,
            fullWidth: true,
            maxWidth: 'xs',
            // After MUI has restored focus: the core finds the event again if it was redrawn.
            slotProps: { transition: { onExited: () => void setTimeout(shown.arg.close) } },
          },
          h(
            DialogTitle,
            { sx: { display: 'flex', alignItems: 'center', gap: 1.5 } },
            h('span', {
              'aria-hidden': true,
              style: { flex: 'none', width: 12, height: 12, borderRadius: '50%', background: details.color ?? ((theme as any).vars ?? theme).palette.primary.main },
            }),
            details.title,
          ),
          h(
            DialogContent,
            null,
            eventDialogContent?.({ event: shown.arg.event, view: shown.arg.view, close }) ??
              h(
                React.Fragment,
                null,
                h(Typography, null, details.when),
                details.allDay && h(Typography, { color: 'text.secondary' }, details.allDayText),
                details.resources.length > 0 && h(Typography, { color: 'text.secondary' }, details.resources.join(', ')),
                details.description && h(Typography, { sx: { mt: 2, whiteSpace: 'pre-line' } }, details.description),
                details.url && h(Link, { href: details.url, sx: { display: 'inline-block', mt: 2 } }, details.openLinkText),
              ),
          ),
          h(DialogActions, null, h(Button, { onClick: close }, details.closeText)),
        ),
    );
  });
export default KairosMuiCalendar;
export { useCalendarController };
