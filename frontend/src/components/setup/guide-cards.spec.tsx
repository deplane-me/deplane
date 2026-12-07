import { fireEvent, render, screen } from '@testing-library/react';

import { GUIDE } from '@/test/guide.ts';

import { GuideCards } from './guide-cards.tsx';

// The guide's screenshots are the website's, by absolute URL (guide.json's
// `image`): one that loads shows; one that doesn't keeps the dashed box,
// never a broken image.

const first = GUIDE.steps.slice(0, 1);
/** The first step's imageAlt. */
const SIGN_UP = "FlightAware's sign-up form";

describe('a guide step', () => {
  it('is the website’s title, sentence and link', () => {
    render(<GuideCards steps={GUIDE.steps} />);
    expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
      '1Create a FlightAware account',
      '2Choose AeroAPI Personal',
      '3Create an API key',
      '4Copy the key into Deplane',
    ]);
    const link = screen.getByRole('link', { name: 'Open sign-up ↗' });
    expect(link).toHaveAttribute('href', 'https://www.flightaware.com/account/join/');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('shows no link when the step has none', () => {
    render(<GuideCards steps={first.map((step) => ({ ...step, link: null }))} />);
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('a guide step’s screenshot', () => {
  it('is the dashed box until the website’s image loads, then the screenshot', () => {
    render(<GuideCards steps={first} />);
    const image = screen.getByAltText(SIGN_UP);
    expect(image).toHaveAttribute('src', 'https://deplane.me/flightaware/1-account.png');
    expect(image).not.toBeVisible();
    expect(screen.getByText(SIGN_UP)).toBeVisible();
    fireEvent.load(image);
    expect(screen.getByRole('img', { name: SIGN_UP })).toBeVisible();
    expect(screen.queryByText('Screenshot')).toBeNull();
  });

  it('stays the dashed box when the image doesn’t load', () => {
    render(<GuideCards steps={first} />);
    fireEvent.error(screen.getByAltText(SIGN_UP));
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Screenshot')).toBeVisible();
  });

  it('is the dashed box, captioned with the title, with no image named at all', () => {
    const { container } = render(
      <GuideCards steps={first.map((step) => ({ ...step, image: null, imageAlt: undefined }))} />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('Screenshot').parentElement).toHaveTextContent(
      'ScreenshotCreate a FlightAware account',
    );
  });
});
