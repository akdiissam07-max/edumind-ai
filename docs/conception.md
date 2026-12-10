# Conception

Le backend est propriétaire des données ; le navigateur affiche les résultats de l’API. La réservation contrôle les chevauchements selon début < fin existante et fin > début existant. L’affectation est transactionnelle et attribue une place unique par étudiant et par session.

```mermaid
classDiagram
class Salle {
  int id
  string nom
  int capacite
  string camera
}
class Session {
  int id
  string matiere
  datetime debut
  datetime fin
}
class Etudiant {
  int id
  string prenom
  string nom
}
class Affectation {
  int place
}
class Evenement {
  int id
  string libelle
  string source
  datetime horodatage
  string statutRevue
}
Salle "1" --> "0..*" Session
Session "1" --> "0..*" Affectation
Etudiant "1" --> "0..*" Affectation
Session "1" --> "0..*" Evenement
```

## API

GET /api/state ; POST /api/rooms ; POST /api/rooms/delete ; POST /api/sessions ; POST /api/allocate ; POST /api/simulate ; POST /api/review.

## Sources de référence (non incorporées)

- Démonstration YOLOv8 / Django : https://www.youtube.com/watch?v=8Z6sSa36aPw
- Démonstration Exam Hall : https://github.com/KrishnaKapoor612/Exam_Hall_cheatting_detection
- Tutoriel vidéo de pose : https://www.youtube.com/watch?v=4VTuqfrOIws
- Données tabulaires (5 500 observations, selon les auteurs) : https://data.mendeley.com/datasets/39xs8th543/1
- Modèles et licences : https://docs.ultralytics.com/models

Ces références ne constituent pas des vidéos d’entraînement autorisées ni des preuves de performance. Vérifier licences, accès, consentements et adéquation des annotations avant utilisation. L’identification des étudiants est actuellement une affectation de place, sans biométrie.
