// @vitest-environment happy-dom
// Mounts the built, partially compiled library; Angular's JIT compiler links it.
import '@angular/compiler';
import { Component, createComponent, provideZonelessChangeDetection, signal, ViewChild } from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { describe, expect, it, vi } from 'vitest';

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('angular component', () => {
  it('mounts, updates, outputs, draws templates and cleans up', async () => {
    const { KairosCalendarComponent } = await import('../dist/angular.mjs' as string);
    const base = { timeZone: 'UTC', initialDate: '2026-03-15', events: [{ title: 'Review', start: '2026-03-11T10:00' }] };
    const options = signal<object>(base);
    const suffix = signal('a');
    const shown = signal(true);
    const clicks: string[] = [];
    class Host {
      options = options;
      suffix = suffix;
      shown = shown;
      calendar: any;
      click = (title: string) => clicks.push(title);
    }
    Component({
      selector: 'test-host',
      standalone: true,
      imports: [KairosCalendarComponent],
      template: `@if (shown()) {
        <kairos-calendar [options]="options()" (eventClick)="click($event.event.title)">
          <ng-template #eventContent let-arg><b class="fw">{{ arg.event.title }}:{{ suffix() }}</b>@if (suffix() === 'b') {<i>!</i>}</ng-template>
          <ng-template #eventDialogContent let-arg><em class="dlg">about {{ arg.event.title }}</em></ng-template>
        </kairos-calendar>
      }`,
    })(Host);
    ViewChild(KairosCalendarComponent)(Host.prototype, 'calendar');

    const app = await createApplication({ providers: [provideZonelessChangeDetection()] });
    const target = document.body.appendChild(document.createElement('div'));
    const ref = createComponent(Host, { environmentInjector: app.injector, hostElement: target });
    app.attachView(ref.hostView);
    const stable = async () => {
      await settle();
      await app.whenStable();
      await settle();
    };
    const text = (selector: string) => [...target.querySelectorAll(selector)].map((n) => n.textContent);
    await stable();
    const calendar = (ref.instance as any).calendar.getApi();
    expect(text('.fw')).toEqual(['Review:a']);

    suffix.set('b');
    await stable();
    expect(text('.kairos-event')).toEqual(['Review:b!']);

    const setOption = vi.spyOn(calendar, 'setOption');
    options.set({ ...base, events: [...base.events, { title: 'Two', start: '2026-03-12' }] });
    await stable();
    expect(setOption.mock.calls.map((c) => c[0])).toEqual(['events']);
    expect(text('.fw')).toEqual(['Review:b', 'Two:b']);
    expect((ref.instance as any).calendar.getApi()).toBe(calendar);

    (target.querySelector('.kairos-event') as HTMLElement).click();
    await stable();
    expect(clicks).toEqual(['Review']);
    expect(text('.dlg')).toEqual(['about Review']);
    calendar.closeEventDialog();
    await stable();
    expect(target.querySelector('.dlg')).toBeNull();

    const destroy = vi.spyOn(calendar, 'destroy');
    shown.set(false);
    await stable();
    expect(destroy).toHaveBeenCalled();
    expect(target.querySelector('.kairos, .fw')).toBeNull();
    app.destroy();
  });
});
