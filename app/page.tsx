import Link from "next/link";

const STEPS = [
  { title: "Поставь телефон", text: "На пол или полку, боком к себе, чтобы в кадре было всё тело." },
  { title: "Тренируйся", text: "Приложение рисует скелет, само считает повторы и подсказывает по технике." },
  { title: "Получи итог", text: "Сколько повторов, какая глубина и короткая заметка тренера на следующую тренировку." },
];

export default function Home() {
  return (
    <div className="space-y-10 py-6">
      <section className="space-y-5 text-center">
        <h1 className="text-4xl font-extrabold leading-tight sm:text-5xl">
          Считай повторы, <span className="text-lime">а не в уме</span>
        </h1>
        <p className="mx-auto max-w-xl text-lg text-soft">
          Поставь телефон, включи камеру: приложение само считает приседания и отжимания и следит за техникой.
        </p>
        <Link
          href="/workout"
          className="inline-block rounded-full bg-lime px-8 py-4 text-lg font-bold text-ink hover:bg-lime-dark"
        >
          Начать тренировку
        </Link>
        <p className="font-semibold text-lime">Видео не покидает Ваш телефон.</p>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {STEPS.map((step, i) => (
          <div key={step.title} className="rounded-2xl border border-edge bg-panel p-5">
            <div className="mb-2 text-sm font-bold text-lime">Шаг {i + 1}</div>
            <h2 className="mb-1 text-lg font-semibold">{step.title}</h2>
            <p className="text-soft">{step.text}</p>
          </div>
        ))}
      </section>

      <section className="space-y-2 rounded-2xl border border-edge bg-panel p-5 text-sm text-soft">
        <h2 className="text-base font-semibold text-text">Как устроена приватность</h2>
        <p>
          Камера и распознавание позы (MediaPipe) работают прямо в браузере. Видео не сохраняется и никуда не
          отправляется.
        </p>
        <p>
          После тренировки на сервер уходят только числа: сколько повторов, какая глубина, какие ошибки техники. По ним
          Gemini пишет короткую заметку.
        </p>
        <p>MediaPipe отправляет в Google обезличенную статистику о скорости своей работы, но не кадры с камеры.</p>
      </section>
    </div>
  );
}
