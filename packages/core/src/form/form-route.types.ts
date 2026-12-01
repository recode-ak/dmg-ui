/** Состояние шага маршрута: значение есть, значения нет или есть замечание. */
export type RouteStepState = 'filled' | 'empty' | 'issue';

/** Шаг маршрута по видимому полю формы. */
export type RouteStep = {
  readonly name: string;
  readonly label: string;
  readonly state: RouteStepState;
  readonly changed: boolean;
};

/** Номер шага из общего числа; `number` считается с единицы. */
export type RoutePosition = {
  readonly number: number;
  readonly total: number;
};
