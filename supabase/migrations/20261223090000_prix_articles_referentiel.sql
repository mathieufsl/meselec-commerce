-- Base de prix, phase 1 : référentiel d'articles types.
-- Chaque ligne de prix (chiffrage_postes) est rattachée à un article type par des règles
-- (expression régulière sur le libellé normalisé). Le rattachement est recalculé par
-- public.chiffrage_rattacher_articles(), sauf pour les lignes rattachées à la main.

create or replace function public.chiffrage_normaliser(_t text)
returns text
language sql
immutable
as $$
  select btrim(regexp_replace(regexp_replace(
    translate(replace(replace(lower(coalesce(_t, '')), 'œ', 'oe'), 'æ', 'ae'),
      'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy'),
    '[^a-z0-9²³]+', ' ', 'g'), '\s+', ' ', 'g'));
$$;

create table if not exists public.prix_articles (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  libelle text not null,
  activite text,
  famille text,
  unite text,
  motif text not null,
  exclure text,
  variante text check (variante in ('section', 'hauteur', 'puissance')),
  priorite integer not null default 50,
  actif boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.chiffrage_postes
  add column if not exists article_id uuid references public.prix_articles (id) on delete set null,
  add column if not exists article_manuel boolean not null default false,
  add column if not exists article_variante text;

create index if not exists chiffrage_postes_article_idx on public.chiffrage_postes (article_id);

do $$
begin
  execute 'drop trigger if exists trg_prix_articles_updated_at on public.prix_articles';
  execute 'create trigger trg_prix_articles_updated_at before update on public.prix_articles for each row execute function public.set_row_updated_at()';
  perform public.commerce_apply_module_policies('prix_articles', 'appels_offres');
end $$;

-- Caractéristique utile à la comparaison : section de câble, hauteur de support, puissance.
create or replace function public.chiffrage_variante(_norm text, _type text)
returns text
language plpgsql
immutable
as $$
declare
  m text[];
begin
  if _type = 'section' then
    m := regexp_match(_norm, '(\d{1,2}) ?x ?(\d{1,3})(?: (\d))?');
    if m is null then return null; end if;
    return m[1] || 'x' || m[2] || coalesce(',' || m[3], '') || ' mm²';
  elsif _type = 'hauteur' then
    m := regexp_match(_norm, '(?:hauteur|\mh|\mht)\M (?:de |utile |jusqu a )?(\d{1,2})(?: (\d{1,2}))? ?m');
    if m is null then
      m := regexp_match(_norm, '\m(\d{1,2})(?: (\d{1,2}))? ?(?:m|ml|metres?)\M');
    end if;
    if m is null or m[1]::int = 0 or m[1]::int > 20 then return null; end if;
    return m[1] || coalesce(',' || m[2], '') || ' m';
  elsif _type = 'puissance' then
    m := regexp_match(_norm, '\m(\d{1,4}) ?w\M');
    if m is null then return null; end if;
    return m[1] || ' W';
  end if;
  return null;
end $$;

create or replace function public.chiffrage_rattacher_articles()
returns integer
language plpgsql
security invoker
as $$
declare
  n integer;
begin
  with norm as (
    select p.id, public.chiffrage_normaliser(p.designation) as t
    from public.chiffrage_postes p
    where not p.article_manuel
  ),
  choix as (
    select distinct on (n.id) n.id, a.id as article_id, a.variante, n.t
    from norm n
    join public.prix_articles a
      on a.actif
     and n.t ~ a.motif
     and (a.exclure is null or n.t !~ a.exclure)
    order by n.id, a.priorite, a.code
  )
  update public.chiffrage_postes p
     set article_id = c.article_id,
         article_variante = public.chiffrage_variante(c.t, c.variante)
    from norm n
    left join choix c on c.id = n.id
   where p.id = n.id
     and (p.article_id is distinct from c.article_id
          or p.article_variante is distinct from public.chiffrage_variante(c.t, c.variante));
  get diagnostics n = row_count;
  return n;
end $$;

-- Référentiel initial. Priorité : le plus petit nombre gagne quand plusieurs règles conviennent.
insert into public.prix_articles (code, libelle, activite, famille, unite, motif, exclure, variante, priorite) values
-- Déposes et reposes
('dep-rep-luminaire', 'Dépose et repose de luminaire', 'ep', 'maintenance', 'u', 'depose et repose.*\m(luminaire|lanterne|projecteur|appareil)', null, null, 5),
('dep-luminaire', 'Dépose de luminaire / lanterne', 'ep', 'maintenance', 'u', '^depose\M.*\m(luminaire|lanterne|projecteur|appareil|crosse et lanterne)', 'repose|fourniture', null, 10),
('dep-support', 'Dépose de support (mât, candélabre, poteau)', 'ep', 'supports', 'u', '^(depose|abattage)\M.*\m(candelabre|mat|mats|support|supports|poteau|potelet|fut)\M', 'repose|fourniture', 'hauteur', 11),
('dep-crosse', 'Dépose de crosse / console', 'ep', 'supports', 'u', '^depose\M.*\m(crosse|console|potence)', 'repose|fourniture', null, 12),
('dep-cable', 'Dépose de câble', 'ep', 'reseaux', 'ml', '^depose\M.*\mcables?\M', 'repose|fourniture', null, 13),
('dep-armoire', 'Dépose d''armoire / coffret', 'ep', 'armoires_coffrets', 'u', '^depose\M.*\m(armoire|coffret)', 'repose|fourniture', null, 14),
('dep-massif', 'Démolition de massif', 'ep', 'genie_civil', 'u', '(^depose|^demolition|^arrachage|^extraction)\M.*\mmassifs?\M', null, null, 15),
('dep-motif', 'Dépose de motif d''illumination', 'illuminations', 'illuminations', 'u', '^depose\M.*\m(motifs?|guirlandes?|illuminations?|decors?|rideaux?|cordons?)\M', 'repose', null, 16),
('dep-autre', 'Dépose (autres ouvrages)', null, null, null, '^depose\M', 'repose|fourniture', null, 90),
-- Illuminations
('ill-pose', 'Pose de motif / guirlande', 'illuminations', 'illuminations', 'u', '^(pose|fixation|installation|mise en place)\M.*\m(motifs?|guirlandes?|decors?|rideaux?|cordons?|traversees?|stalactites?)\M', null, null, 20),
('ill-location', 'Location de motif d''illumination', 'illuminations', 'illuminations', 'u', '\mlocation\M.*\m(motifs?|decors?|illuminations?|guirlandes?)\M', null, null, 21),
('ill-guirlande', 'Guirlande / cordon / rideau lumineux', 'illuminations', 'illuminations', 'ml', '\m(guirlandes?|cordons?|rideaux?|stalactites?|filets?|chainettes?|flash)\M', null, null, 22),
('ill-motif', 'Motif d''illumination (achat)', 'illuminations', 'illuminations', 'u', '\m(motifs?|decors?|traversees?|illuminations?|sapin|boule|structure lumineuse)\M', 'eclairage public', null, 30),
('ill-alim', 'Prise d''illumination / redresseur', 'illuminations', 'illuminations', 'u', '\m(prises? (guirlande|illumination|d illumination)|redresseurs?|transformateur 24)\M', null, null, 19),
-- Exploitation et maintenance
('mnt-astreinte', 'Astreinte', 'ep', 'astreinte', 'forfait', '\mastreinte', null, null, 25),
('mnt-tournee', 'Tournée de contrôle', 'ep', 'tournee', 'forfait', '\mtournees?\M', null, null, 26),
('mnt-forfait', 'Maintenance au point lumineux / forfait annuel', 'ep', 'maintenance', 'u', '(maintenance (preventive|curative|annuelle)|entretien (annuel|preventif)|forfait (annuel|d entretien|de maintenance)|par point lumineux|\mpoint lumineux\M)', null, null, 27),
('mnt-nacelle', 'Camion nacelle (location)', null, 'location_materiel', 'heure', '\mnacelles?\M', null, null, 28),
('mnt-engin', 'Camion / engin (location)', null, 'location_materiel', 'heure', '\m(camion|pelle|minipelle|grue|engin|vehicule|compresseur|tractopelle)\M', null, null, 60),
('mo-heure', 'Main-d''œuvre (heure)', null, 'main_oeuvre', 'heure', '(\mmain d oeuvre\M|\m(monteur|electricien|chef d equipe|technicien|ouvrier|ingenieur)\M.*\m(heure|heures|horaire)\M|\m(heure|heures|horaire)\M.*\m(monteur|electricien|chef d equipe|technicien|ouvrier|ingenieur)\M)', null, null, 29),
('etudes', 'Plans, récolement, études, GMAO', null, 'etudes_donnees', 'forfait', '\m(recolement|georeferenc\w*|gmao|plans? d execution|etudes?|diagnostic|releve|inventaire)\M', null, null, 31),
('chantier-installation', 'Installation de chantier, signalisation temporaire', null, 'prestations_chantier', 'forfait', '(installation de chantier|amenee|repli|constat d huissier|signalisation temporaire|panneaux? de chantier|barrieres?|balisage)', null, null, 32),
-- Signalisation lumineuse tricolore
('slt-feux', 'Signalisation tricolore (feux, contrôleur, détection)', 'ep', 'maintenance', 'u', '\m(feux|feu tricolore|tricolore|controleur|carrefour|signaux|signal|boucle de detection|repetiteur|bouton pieton|sonore)\M', null, null, 33),
-- Armoires et commande
('arm-horloge', 'Horloge astronomique / télégestion', 'ep', 'armoires_coffrets', 'u', '\m(horloges?|astronomique|telegestion|telegere\w*|cellule photo\w*|interrupteur crepusculaire|modem|lumandar)\M', null, null, 35),
('arm-branchement', 'Branchement (Enedis)', 'ep', 'armoires_coffrets', 'u', '\mbranchements?\M', null, null, 36),
('arm-armoire', 'Armoire / coffret de commande', 'ep', 'armoires_coffrets', 'u', '\m(armoires?|coffrets?|socle)\M', null, null, 37),
('arm-disjoncteur', 'Disjoncteur / protection', null, 'armoires_coffrets', 'u', '\m(disjoncteurs?|differentiels?|fusibles?|interrupteur|parafoudre|contacteurs?|sectionneur|vigi)\M', null, null, 38),
-- Luminaires
('lum-appareillage', 'Appareillage (driver, platine, ballast)', 'ep', 'luminaires', 'u', '\m(drivers?|appareillages?|platines?|ballasts?|amorceurs?|condensateurs?|bloc optique|kit led|module led)\M', null, null, 40),
('lum-lampe', 'Lampe (remplacement)', 'ep', 'luminaires', 'u', '(^(fourniture( et pose)?|remplacement)( d une| de| des| du)? lampes?\M|\mlampes? (sodium|shp|iodure|cosmo|mercure|fluo\w*|led)\M)', 'luminaire|lanterne|projecteur', 'puissance', 41),
('lum-borne', 'Borne / balise lumineuse', 'ep', 'luminaires', 'u', '(\mbornes? (lumineuses?|d eclairage|led)\M|\mbalises?\M)', null, null, 42),
('lum-encastre', 'Encastré de sol', 'ep', 'luminaires', 'u', '\mencastres? (de |au )?sol\M', null, null, 43),
('lum-projecteur', 'Projecteur LED', 'ep', 'luminaires', 'u', '\mprojecteurs?\M', null, 'puissance', 44),
('lum-style', 'Lanterne de style LED', 'ep', 'luminaires', 'u', '\m(luminaires?|lanternes?)\M.*\m(style|historique|patrimonial|ancienne|villa|lyre)\M', null, null, 45),
('cfo-securite', 'Éclairage de sécurité (BAES)', 'cfo', 'luminaires', 'u', '\m(baes|baeh|bloc autonome|blocs autonomes|eclairage de securite)\M', null, null, 46),
('cfo-interieur', 'Luminaire intérieur (dalle, réglette, hublot)', 'cfo', 'luminaires', 'u', '\m(dalles? led|reglettes?|hublots?|downlights?|spots?|plafonniers?|tubes? led|appliques?)\M', null, null, 47),
('lum-led', 'Luminaire / lanterne LED fonctionnel', 'ep', 'luminaires', 'u', '\m(luminaires?|lanternes?|appareils? d eclairage)\M', null, 'puissance', 48),
-- Supports
('sup-peinture', 'Remise en peinture de support', 'ep', 'supports', 'u', '\mpeinture\M.*\m(candelabres?|mats?|supports?|crosses?|consoles?|poteaux?)\M|\m(candelabres?|mats?|supports?)\M.*\mpeinture\M', null, 'hauteur', 49),
('sup-mat', 'Mât / candélabre', 'ep', 'supports', 'u', '\m(candelabres?|mats?|futs?|colonnes?|supports? (cylindro|conique|droit))\M', 'nacelle', 'hauteur', 50),
('sup-crosse', 'Crosse / console', 'ep', 'supports', 'u', '\m(crosses?|consoles?|potences?)\M', null, null, 51),
('sup-poteau', 'Poteau (béton, bois)', 'ep', 'supports', 'u', '\mpoteaux?\M', null, 'hauteur', 52),
('sup-potelet', 'Potelet / borne', null, 'supports', 'u', '\mpotelets?\M', null, null, 53),
-- Réseaux
('res-cable-aerien', 'Câble aérien torsadé', 'ep', 'reseaux', 'ml', '\m(torsade|prc|aerien|tendu|elevation|facade)\M.*\mcables?\M|\mcables?\M.*\m(torsade|prc|aerien|elevation|facade)\M', null, 'section', 55),
('res-cable-slt', 'Câble SLT / signalisation / télécom', 'ep', 'reseaux', 'ml', '\mcables?\M.*\m(slt|signalisation|telecom|fibre|multipaires?|detection)\M|\m(slt|fibre optique)\M.*\mcables?\M', null, 'section', 56),
('res-cable', 'Câble BT souterrain (U1000 R2V / RO2V)', 'ep', 'reseaux', 'ml', '\m(cables?|r2v|ro2v|u1000\w*|rvfv|h07\w*|ar2v)\M', null, 'section', 57),
('res-terre', 'Câblette / mise à la terre', 'ep', 'reseaux', 'ml', '\m(cablette|mise a la terre|piquet de terre|prise de terre|liaison equipotentielle)\M', null, null, 54),
('res-jonction', 'Boîte de jonction / raccordement', 'ep', 'reseaux', 'u', '\m(jonctions?|boites?|derivations?|epissures?|remontee aero\w*)\M', null, null, 58),
('res-fourreau', 'Fourreau TPC / gaine', null, 'reseaux', 'ml', '\m(fourreaux?|tpc|gaines?|aiguillage)\M', null, null, 59),
-- Génie civil et VRD
('gc-massif', 'Massif béton pour support', 'ep', 'genie_civil', 'u', '\mmassifs?\M', null, 'hauteur', 61),
('gc-regard', 'Regard / chambre de tirage', null, 'genie_civil', 'u', '\m(regards?|chambres?|tampons?|trappes?)\M', null, null, 62),
('gc-tranchee', 'Tranchée', null, 'genie_civil', 'ml', '\mtranchees?\M', null, null, 63),
('gc-forage', 'Fonçage / forage dirigé', null, 'genie_civil', 'ml', '\m(foncage|forage|fusee)\M', null, null, 64),
('vrd-enrobe', 'Enrobé (fourniture et mise en œuvre)', 'vrd', 'genie_civil', 'm²', '\m(enrobes?|bb|bbsg|bbm|asphalte|enduit)\M', null, null, 65),
('vrd-bordure', 'Bordure / caniveau', 'vrd', 'genie_civil', 'ml', '\m(bordures?|caniveaux?|cc1|cs1|t2|t3|p1)\M', null, null, 66),
('vrd-dallage', 'Dallage / pavage', 'vrd', 'genie_civil', 'm²', '\m(dalles?|dallage|paves?|pavage|beton desactive|beton balaye)\M', null, null, 67),
('vrd-grave', 'Grave / couche de forme / GNT', 'vrd', 'genie_civil', 'm²', '\m(gnt|graves?|couche de forme|couche de fondation|ballast|concasse|sable)\M', null, null, 68),
('vrd-terrassement', 'Terrassement / déblais / évacuation', 'vrd', 'genie_civil', 'm³', '\m(terrassements?|deblais?|fouilles?|remblais?|purge|evacuation|decharge)\M', null, null, 69),
('vrd-demolition', 'Démolition / sciage / rabotage', 'vrd', 'genie_civil', 'm²', '\m(demolition|sciage|decroutage|rabotage|decapage|fraisage)\M', null, null, 70),
('vrd-assainissement', 'Canalisation / assainissement', 'vrd', 'genie_civil', 'ml', '\m(canalisations?|collecteurs?|assainissement|pvc cr\d*|tuyaux?|avaloirs?|bouches? d egout|grilles?|siphons?|gargouilles?|chemisage)\M', null, null, 71),
('vrd-espaces-verts', 'Espaces verts (plantation, gazon)', 'vrd', 'genie_civil', 'u', '\m(plantations?|arbres?|arbustes?|gazon|engazonnement|vivaces?|terre vegetale|paillage|haie|tuteur\w*)\M', null, null, 72),
('vrd-marquage', 'Signalisation horizontale / verticale', 'vrd', 'prestations_chantier', 'u', '\m(marquage|bandes?|passage pieton|panneaux?|panonceaux?|signalisation verticale|signalisation horizontale)\M', null, null, 73),
('vrd-mobilier', 'Mobilier urbain (borne, barrière, banc)', 'vrd', 'genie_civil', 'u', '\m(bornes?|barrieres?|bancs?|corbeilles?|arceaux?|appuis velos?|mobilier)\M', null, null, 74),
('vrd-beton', 'Béton (fourniture et coulage)', null, 'genie_civil', 'm³', '\mbeton\M', null, null, 80),
-- CFO
('cfo-appareillage', 'Appareillage CFO (prise, interrupteur)', 'cfo', null, 'u', '\m(prises?|interrupteurs?|va et vient|poussoirs?|detecteurs?)\M', null, null, 75),
('irve-borne', 'Borne de recharge (IRVE)', null, null, 'u', '\m(irve|recharge|wallbox|point de charge)\M', null, null, 34)
on conflict (code) do update set
  libelle = excluded.libelle, activite = excluded.activite, famille = excluded.famille,
  unite = excluded.unite, motif = excluded.motif, exclure = excluded.exclure,
  variante = excluded.variante, priorite = excluded.priorite;

select public.chiffrage_rattacher_articles();
