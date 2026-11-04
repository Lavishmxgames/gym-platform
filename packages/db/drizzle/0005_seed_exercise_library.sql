-- Public exercise library and system bars.
-- Text only: names, categories and short descriptions in Spanish and English. There are no images or
-- animations here, see docs/exercise-library.md for the open question about their license.
-- It can run again without creating duplicates: every insert skips what already exists.

-- 1. System bars. Real bars vary, so each person can override the weight with a bar of their own
INSERT INTO public.bars (name, weight_kg, notes) VALUES
  ('Olympic bar', 20, 'Standard olympic barbell. Check yours, bars in gyms vary'),
  ('Women olympic bar', 15, 'Olympic barbell for women. Check yours, bars in gyms vary'),
  ('Technique bar', 7, 'Light training bar, often between 5 and 8 kg'),
  ('EZ curl bar', 10, 'Varies between 7 and 12 kg'),
  ('Trap bar', 25, 'Varies between 20 and 30 kg, check yours')
ON CONFLICT (name) WHERE user_id IS NULL DO NOTHING;
--> statement-breakpoint

-- 2. Public exercises with their translations. They have no owner and only an admin can change them
DO $$
DECLARE
  r record;
  seeded_id uuid;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    -- lower body
    ('back-squat', 'strength', ARRAY['quadriceps','glutes','hamstrings'], 'barbell', 'Olympic bar',
     'Back squat', 'Squat with the barbell on the upper back.',
     'Sentadilla trasera', 'Sentadilla con la barra apoyada en la parte alta de la espalda.'),
    ('front-squat', 'strength', ARRAY['quadriceps','glutes','core'], 'barbell', 'Olympic bar',
     'Front squat', 'Squat with the barbell resting on the front of the shoulders.',
     'Sentadilla frontal', 'Sentadilla con la barra apoyada en la parte delantera de los hombros.'),
    ('bulgarian-split-squat', 'strength', ARRAY['quadriceps','glutes'], 'dumbbell', NULL,
     'Bulgarian split squat', 'Single leg squat with the rear foot raised on a bench.',
     'Sentadilla búlgara', 'Sentadilla a una pierna con el pie trasero apoyado en un banco.'),
    ('leg-press', 'strength', ARRAY['quadriceps','glutes'], 'machine', NULL,
     'Leg press', 'Push a weighted platform away with the legs on a machine.',
     'Prensa de piernas', 'Empuje de una plataforma con peso usando las piernas en una máquina.'),
    ('romanian-deadlift', 'strength', ARRAY['hamstrings','glutes','lower_back'], 'barbell', 'Olympic bar',
     'Romanian deadlift', 'Hip hinge lowering the barbell along the legs with soft knees.',
     'Peso muerto rumano', 'Bisagra de cadera bajando la barra pegada a las piernas con las rodillas ligeramente flexionadas.'),
    ('deadlift', 'strength', ARRAY['glutes','hamstrings','lower_back','back'], 'barbell', 'Olympic bar',
     'Deadlift', 'Lift the barbell from the floor to standing.',
     'Peso muerto', 'Levantamiento de la barra desde el suelo hasta quedar de pie.'),
    ('trap-bar-deadlift', 'strength', ARRAY['quadriceps','glutes','hamstrings','back'], 'trap_bar', 'Trap bar',
     'Trap bar deadlift', 'Deadlift standing inside a hexagonal bar.',
     'Peso muerto con barra hexagonal', 'Peso muerto de pie dentro de una barra hexagonal.'),
    ('hip-thrust', 'strength', ARRAY['glutes'], 'barbell', 'Olympic bar',
     'Hip thrust', 'Drive the hips up with the upper back on a bench and the barbell across the hips.',
     'Empuje de cadera', 'Elevación de la cadera con la espalda alta en un banco y la barra sobre las caderas.'),
    ('walking-lunge', 'strength', ARRAY['quadriceps','glutes'], 'dumbbell', NULL,
     'Walking lunge', 'Alternate steps forward, lowering into a lunge each time.',
     'Zancada caminando', 'Pasos alternos hacia delante bajando a una zancada en cada uno.'),
    ('leg-curl', 'strength', ARRAY['hamstrings'], 'machine', NULL,
     'Leg curl', 'Bend the knees against resistance to work the back of the thigh.',
     'Curl femoral', 'Flexión de rodillas contra resistencia para trabajar la parte trasera del muslo.'),
    ('leg-extension', 'strength', ARRAY['quadriceps'], 'machine', NULL,
     'Leg extension', 'Extend the knees against resistance to work the front of the thigh.',
     'Extensión de piernas', 'Extensión de rodillas contra resistencia para trabajar la parte delantera del muslo.'),
    ('standing-calf-raise', 'strength', ARRAY['calves'], 'machine', NULL,
     'Standing calf raise', 'Raise the heels against resistance.',
     'Elevación de talones de pie', 'Elevación de los talones contra resistencia.'),
    -- upper body
    ('bench-press', 'strength', ARRAY['chest','triceps','shoulders'], 'barbell', 'Olympic bar',
     'Bench press', 'Press the barbell up from the chest, lying on a flat bench.',
     'Press de banca', 'Empuje de la barra desde el pecho, tumbado en un banco plano.'),
    ('incline-bench-press', 'strength', ARRAY['chest','shoulders','triceps'], 'barbell', 'Olympic bar',
     'Incline bench press', 'Bench press on a bench tilted upward.',
     'Press inclinado', 'Press de banca en un banco inclinado hacia arriba.'),
    ('overhead-press', 'strength', ARRAY['shoulders','triceps'], 'barbell', 'Olympic bar',
     'Overhead press', 'Press the barbell from the shoulders to overhead, standing.',
     'Press militar', 'Empuje de la barra desde los hombros hasta por encima de la cabeza, de pie.'),
    ('dumbbell-shoulder-press', 'strength', ARRAY['shoulders','triceps'], 'dumbbell', NULL,
     'Dumbbell shoulder press', 'Press two dumbbells from the shoulders to overhead.',
     'Press de hombros con mancuernas', 'Empuje de dos mancuernas desde los hombros hasta por encima de la cabeza.'),
    ('barbell-row', 'strength', ARRAY['back','biceps'], 'barbell', 'Olympic bar',
     'Barbell row', 'Pull the barbell to the torso with the trunk leaning forward.',
     'Remo con barra', 'Tirón de la barra hacia el torso con el tronco inclinado hacia delante.'),
    ('pull-up', 'strength', ARRAY['back','biceps'], 'bodyweight', NULL,
     'Pull-up', 'Pull the body up to a bar with an overhand grip.',
     'Dominada', 'Tirón del cuerpo hacia una barra con agarre pronado.'),
    ('chin-up', 'strength', ARRAY['back','biceps'], 'bodyweight', NULL,
     'Chin-up', 'Pull the body up to a bar with an underhand grip.',
     'Dominada supina', 'Tirón del cuerpo hacia una barra con agarre supino.'),
    ('lat-pulldown', 'strength', ARRAY['back','biceps'], 'cable', NULL,
     'Lat pulldown', 'Pull a bar down to the chest on a cable machine.',
     'Jalón al pecho', 'Tirón de una barra hacia el pecho en una polea.'),
    ('seated-cable-row', 'strength', ARRAY['back','biceps'], 'cable', NULL,
     'Seated cable row', 'Pull a handle to the torso while seated at a cable machine.',
     'Remo sentado en polea', 'Tirón de un agarre hacia el torso, sentado en una polea.'),
    ('face-pull', 'strength', ARRAY['rear_deltoids','upper_back'], 'cable', NULL,
     'Face pull', 'Pull a rope toward the face with the elbows high.',
     'Face pull', 'Tirón de una cuerda hacia la cara con los codos altos.'),
    ('dumbbell-curl', 'strength', ARRAY['biceps'], 'dumbbell', NULL,
     'Dumbbell curl', 'Bend the elbows to lift the dumbbells.',
     'Curl con mancuernas', 'Flexión de los codos para subir las mancuernas.'),
    ('triceps-pushdown', 'strength', ARRAY['triceps'], 'cable', NULL,
     'Triceps pushdown', 'Extend the elbows pushing a cable handle down.',
     'Empuje de tríceps en polea', 'Extensión de los codos empujando un agarre de polea hacia abajo.'),
    ('farmer-walk', 'strength', ARRAY['forearms','core','traps'], 'dumbbell', NULL,
     'Farmer walk', 'Walk carrying a heavy weight in each hand.',
     'Paseo del granjero', 'Caminata cargando un peso pesado en cada mano.'),
    ('suitcase-carry', 'core', ARRAY['core','forearms'], 'dumbbell', NULL,
     'Suitcase carry', 'Walk carrying a heavy weight in one hand without leaning to the side.',
     'Cargada de maleta', 'Caminata cargando un peso pesado en una sola mano sin inclinarse hacia el lado.'),
    -- jumps and sprints
    ('box-jump', 'plyometric', ARRAY['quadriceps','glutes','calves'], 'box', NULL,
     'Box jump', 'Jump onto a box and land softly.',
     'Salto al cajón', 'Salto sobre un cajón aterrizando con suavidad.'),
    ('pogo-jump', 'plyometric', ARRAY['calves'], 'bodyweight', NULL,
     'Pogo jump', 'Quick small jumps bouncing on the balls of the feet.',
     'Salto pogo', 'Saltos pequeños y rápidos rebotando sobre la parte delantera del pie.'),
    ('sled-push', 'sprint', ARRAY['quadriceps','glutes','calves'], 'sled', NULL,
     'Sled push', 'Push a loaded sled across the floor.',
     'Empuje de trineo', 'Empuje de un trineo cargado a lo largo del suelo.'),
    ('sprint-30m', 'sprint', ARRAY['quadriceps','hamstrings','glutes','calves'], 'bodyweight', NULL,
     '30 m sprint', 'Run 30 meters at maximum speed.',
     'Sprint de 30 m', 'Carrera de 30 metros a máxima velocidad.'),
    -- core
    ('pallof-press', 'core', ARRAY['core'], 'cable', NULL,
     'Pallof press', 'Press a cable away from the chest while resisting rotation.',
     'Press Pallof', 'Empuje de una polea alejándola del pecho mientras se resiste la rotación.'),
    ('side-plank', 'core', ARRAY['core'], 'bodyweight', NULL,
     'Side plank', 'Hold the body in a straight line on one forearm.',
     'Plancha lateral', 'Mantener el cuerpo en línea recta apoyado en un antebrazo.'),
    ('plank', 'core', ARRAY['core'], 'bodyweight', NULL,
     'Plank', 'Hold a straight line on the forearms and toes.',
     'Plancha', 'Mantener una línea recta apoyado en los antebrazos y la punta de los pies.'),
    ('dead-bug', 'core', ARRAY['core'], 'bodyweight', NULL,
     'Dead bug', 'Lying on the back, extend the opposite arm and leg while keeping the lower back still.',
     'Dead bug', 'Tumbado boca arriba, extensión del brazo y la pierna contrarios sin mover la zona lumbar.'),
    ('medicine-ball-rotational-throw', 'core', ARRAY['core','shoulders'], 'medicine_ball', NULL,
     'Rotational medicine ball throw', 'Throw a medicine ball with a rotation of the trunk.',
     'Lanzamiento rotacional de balón medicinal', 'Lanzamiento de un balón medicinal con una rotación del tronco.'),
    -- neck
    ('isometric-neck-hold', 'neck', ARRAY['neck'], 'bodyweight', NULL,
     'Isometric neck hold', 'Hold the head in a fixed position against light resistance, with control.',
     'Isométrico de cuello', 'Mantener la cabeza en una posición fija contra una resistencia ligera, con control.'),
    ('neck-flexion-extension', 'neck', ARRAY['neck'], 'bodyweight', NULL,
     'Neck flexion and extension', 'Controlled movement of the head forward and back against light resistance.',
     'Flexión y extensión de cuello', 'Movimiento controlado de la cabeza hacia delante y hacia atrás contra una resistencia ligera.'),
    -- mobility
    ('hip-flexor-stretch', 'mobility', ARRAY['hip_flexors'], 'bodyweight', NULL,
     'Hip flexor stretch', 'Kneeling stretch for the front of the hip.',
     'Estiramiento de flexores de cadera', 'Estiramiento de rodillas para la parte delantera de la cadera.'),
    ('thoracic-rotation', 'mobility', ARRAY['upper_back'], 'bodyweight', NULL,
     'Thoracic rotation', 'Rotate the upper back while keeping the hips still.',
     'Rotación torácica', 'Rotación de la espalda alta manteniendo las caderas quietas.'),
    ('ankle-mobility', 'mobility', ARRAY['calves'], 'bodyweight', NULL,
     'Ankle mobility drill', 'Move the knee over the toes while keeping the heel on the floor.',
     'Movilidad de tobillo', 'Llevar la rodilla sobre los dedos del pie manteniendo el talón en el suelo.'),
    ('band-pull-apart', 'mobility', ARRAY['rear_deltoids','upper_back'], 'band', NULL,
     'Band pull-apart', 'Pull a resistance band apart with straight arms.',
     'Apertura con banda', 'Separar una banda elástica con los brazos estirados.'),
    -- conditioning
    ('rowing-machine', 'conditioning', ARRAY['full_body'], 'machine', NULL,
     'Rowing machine', 'Aerobic rowing on an ergometer.',
     'Remo en ergómetro', 'Remo aeróbico en un ergómetro.'),
    ('easy-run-zone-2', 'conditioning', ARRAY['cardio'], 'bodyweight', NULL,
     'Easy run, zone 2', 'Run at a pace where a conversation is possible.',
     'Carrera suave, zona 2', 'Carrera a un ritmo en el que se puede mantener una conversación.'),
    ('walk', 'conditioning', ARRAY['cardio'], 'bodyweight', NULL,
     'Walk', 'Walk at a steady pace.',
     'Caminata', 'Caminata a un ritmo constante.')
  ) AS v(slug, category, muscles, equipment, bar_name, name_en, desc_en, name_es, desc_es)
  LOOP
    INSERT INTO public.exercises (slug, category, primary_muscles, equipment, default_bar_id, is_public, created_by)
    VALUES (
      r.slug,
      r.category::public.exercise_category,
      r.muscles,
      r.equipment,
      (SELECT b.id FROM public.bars b WHERE b.user_id IS NULL AND b.name = r.bar_name),
      true,
      NULL
    )
    ON CONFLICT (slug) WHERE is_public DO NOTHING;

    SELECT e.id INTO seeded_id FROM public.exercises e WHERE e.slug = r.slug AND e.is_public;

    INSERT INTO public.exercise_translations (exercise_id, locale, name, description)
    VALUES
      (seeded_id, 'en', r.name_en, r.desc_en),
      (seeded_id, 'es', r.name_es, r.desc_es)
    ON CONFLICT (exercise_id, locale) DO NOTHING;
  END LOOP;
END
$$;
