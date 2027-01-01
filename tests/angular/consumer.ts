// Compiled ahead of time against the built package: types, inputs, outputs and templates.
import { Component } from '@angular/core';
import { KairosCalendarComponent } from '@ianmora97/kairos/angular';

@Component({
  selector: 'consumer-root',
  standalone: true,
  imports: [KairosCalendarComponent],
  template: `<kairos-calendar [options]="options" (eventClick)="open($event.event.title)" (loading)="busy = $event">
    <ng-template #eventContent let-arg><b>{{ arg.event.title }}</b></ng-template>
  </kairos-calendar>`,
})
export class ConsumerComponent {
  options = { initialView: 'timeGridWeek' };
  busy = false;
  open(title: string): void {
    console.log(title);
  }
}
