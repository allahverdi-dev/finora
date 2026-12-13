import { t } from '../i18n.js';
/**
 * Savings goals.
 *
 * A goal without a target date is a first-class case, not an error: it simply
 * shows progress and no suggested contribution, rather than inventing a
 * deadline the user never set.
 */

import { el, icon, card, button, iconButton, emptyState, progressBar, toast, confirmDialog } from '../ui.js';
import { evaluateAll, goalsSummary, deleteGoal, restoreGoal, describeDeadline } from '../goals.js';
import { openGoalForm, openContributionForm } from '../forms.js';
import { formatMoney, formatPercent, formatDate } from '../utils.js';

function goalCard(evaluation, refresh) {
  const { goal } = evaluation;
  const currency = goal.currency;

  const statusChip = evaluation.complete
    ? el('span', { className: 'chip chip--ok' }, [icon('check', { size: 11 }), el('span', { text: 'Reached' })])
    : evaluation.overdue
      ? el('span', { className: 'chip chip--over' }, [icon('alert', { size: 11 }), el('span', { text: 'Past target date' })])
      : el('span', { className: 'chip' }, [el('span', { className: 'chip__dot' }), el('span', { text: describeDeadline(evaluation) })]);

  const stats = [
    { label: 'Remaining', value: formatMoney(evaluation.remaining, currency) },
    {
      label: 'Target date',
      value: evaluation.hasDeadline ? formatDate(goal.targetDate, { withYear: true }) : 'Not set'
    },
    {
      label: 'Time left',
      value: evaluation.hasDeadline ? describeDeadline(evaluation) : '—'
    },
    {
      label: 'Suggested monthly',
      value: evaluation.suggestedMonthly === null
        ? 'Set a date'
        : formatMoney(evaluation.suggestedMonthly, currency)
    }
  ];

  return el('article', { className: `goal-card${evaluation.complete ? ' goal-card--done' : ''}` }, [
    el('div', { className: 'goal-card__head' }, [
      el('div', { className: 'goal-card__titles' }, [
        el('h3', { className: 'goal-card__name', text: goal.name }),
        statusChip
      ]),
      el('div', { className: 'goal-card__actions' }, [
        iconButton('edit', `Edit ${goal.name}`, () => openGoalForm({ goal, onSaved: refresh })),
        iconButton('trash', `Delete ${goal.name}`, async () => {
          const confirmed = await confirmDialog({
            title: 'Delete goal?',
            message: `"${goal.name}" and its saved progress of ${formatMoney(goal.currentAmount, currency)} will be removed.`,
            confirmLabel: 'Delete',
            danger: true
          });
          if (!confirmed) return;

          const removed = deleteGoal(goal.id);
          refresh();
          toast('Goal deleted.', {
            action: { label: 'Undo', onClick: () => { restoreGoal(removed); refresh(); } }
          });
        }, { danger: true })
      ])
    ]),

    el('div', {}, [
      el('div', { className: 'goal-card__figures' }, [
        el('span', { className: 'goal-card__current', text: formatMoney(goal.currentAmount, currency) }),
        el('span', { className: 'goal-card__target', text: `of ${formatMoney(goal.targetAmount, currency)}` }),
        el('span', { className: 'goal-card__target', text: `· ${evaluation.percent}%` })
      ]),
      el('div', { className: 'mt-2' }, [
        progressBar(evaluation.progress, evaluation.complete ? 'normal' : 'normal', {
          label: `${goal.name}: ${formatPercent(evaluation.progress, 0)} funded, `
            + `${formatMoney(goal.currentAmount, currency)} of ${formatMoney(goal.targetAmount, currency)}.`
        })
      ])
    ]),

    el('div', { className: 'goal-card__stats' }, stats.map((stat) => el('div', { className: 'goal-stat' }, [
      el('span', { className: 'goal-stat__label', text: stat.label }),
      el('span', { className: 'goal-stat__value', text: stat.value })
    ]))),

    el('div', { className: 'goal-card__foot' }, [
      button(evaluation.complete ? 'Adjust amount' : 'Add contribution', {
        variant: evaluation.complete ? 'secondary' : 'primary',
        iconName: 'plus',
        small: true,
        onClick: () => openContributionForm({ goal, onSaved: refresh })
      })
    ])
  ]);
}

export function render({ state, refresh }) {
  const rows = evaluateAll(state);
  const summary = goalsSummary(state);

  const header = el('header', { className: 'page-head' }, [
    el('div', { className: 'page-head__text' }, [
      el('p', { className: 'page-head__eyebrow', text: 'Saving' }),
      el('h1', { className: 'page-head__title', text: t('Goals') }),
      el('p', {
        className: 'page-head__sub',
        text: 'What you are saving towards, how far along you are, and what it takes each month to get there.'
      })
    ]),
    el('div', { className: 'page-head__actions' }, [
      button('New goal', {
        variant: 'primary',
        iconName: 'plus',
        onClick: () => openGoalForm({ onSaved: refresh })
      })
    ])
  ]);

  if (!rows.length) {
    return el('div', { className: 'stack' }, [
      header,
      card({
        body: emptyState({
          iconName: 'target',
          title: 'No goals yet',
          text: 'Name something you are saving for and set a target. Finora will track progress and, '
            + 'if you give it a date, work out what to put aside each month.',
          action: button('Create your first goal', {
            variant: 'primary',
            iconName: 'plus',
            onClick: () => openGoalForm({ onSaved: refresh })
          })
        })
      })
    ]);
  }

  return el('div', { className: 'stack' }, [
    header,

    el('div', { className: 'grid grid--kpi' }, [
      el('article', { className: 'stat' }, [
        el('p', { className: 'stat__label', text: 'Saved' }),
        el('p', { className: 'stat__value num', text: formatMoney(summary.saved, summary.currency) })
      ]),
      el('article', { className: 'stat' }, [
        el('p', { className: 'stat__label', text: 'Target' }),
        el('p', { className: 'stat__value num', text: formatMoney(summary.target, summary.currency) })
      ]),
      el('article', { className: 'stat' }, [
        el('p', { className: 'stat__label', text: 'Still needed' }),
        el('p', { className: 'stat__value num', text: formatMoney(summary.remaining, summary.currency) })
      ]),
      el('article', { className: 'stat' }, [
        el('p', { className: 'stat__label', text: 'Overall progress' }),
        el('p', { className: 'stat__value num', text: formatPercent(summary.progress, 0) }),
        el('p', { className: 'stat__note' }, [
          el('span', { text: `${summary.complete} of ${summary.count} reached` })
        ])
      ])
    ]),

    el('div', { className: 'grid grid--cards' }, rows.map((evaluation) => goalCard(evaluation, refresh)))
  ]);
}
