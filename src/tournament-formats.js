import { SWISS_MIN_COMPETITORS } from '../shared/tournament-swiss.ts';

// Catálogo compartido por el formulario y la ficha. Las imágenes son SVG locales.
export const formats = [
  // Duelo simple: exactamente dos cuentas; no requiere varias rondas ni una llave.
  { id: 'DUEL', name: 'Duelo 1v1', tag: 'Vos contra tu rival', description: 'Dos personas compiten cara a cara siguiendo las reglas acordadas. Podés organizarlo con juez o dejar la decisión en manos del organizador.', example: 'Una partida de LoL, un duelo de penales o una trivia entre dos amigos.', detail: 'Exactamente 2 participantes. Elegí más abajo quién decide el resultado y acordá si se juega una sola prueba o al mejor de varias.' },
  { id: 'ROUND_ROBIN', name: 'Round Robin', tag: 'Todos contra todos', description: 'Cada participante se enfrenta a todos los demás. La clasificación se decide por los resultados acumulados.', example: 'Con 4 participantes se disputan 6 encuentros; cada persona juega 3 veces.', detail: 'Ideal para grupos pequeños que quieren jugar varias veces. Las reglas de puntuación y desempate se acuerdan antes de empezar.' },
  { id: 'SINGLE_ELIMINATION', name: 'Eliminación directa', tag: 'Ganás y avanzás', description: 'Quien gana avanza a la siguiente ronda. Quien pierde queda eliminado hasta que la final define al campeón.', example: 'Con 8 participantes hay 7 encuentros: cuartos, semifinales y final.', detail: 'Rápido y fácil de seguir. Si el número no completa una llave, algunas personas pasan la primera ronda sin jugar.' },
  { id: 'DOUBLE_ELIMINATION', name: 'Doble eliminación', tag: 'Una segunda oportunidad', minParticipants: 3, description: 'La primera derrota te envía a la llave de perdedores. Una segunda derrota en esa llave te elimina. Los ganadores de ambas llaves se enfrentan en la gran final.', example: 'Podés perder un encuentro y todavía llegar al primer puesto.', detail: 'La gran final se juega a un solo cruce.' },
  { id: 'SWISS', name: 'Sistema suizo', tag: 'Rivales de puntaje parecido', minParticipants: SWISS_MIN_COMPETITORS, description: 'Todos siguen jugando aunque pierdan. Cada ronda junta a rivales de puntaje parecido y procura evitar cruces repetidos.', example: 'Con 8 competidores se juegan 3 rondas. Si el número es impar, alguien recibe un pase libre.', detail: 'Cada victoria o pase libre da 1 punto. En un empate cuenta la suma de puntos de los rivales enfrentados. Si persiste, decide el orden del sorteo inicial.' },
  { id: 'FREE_FOR_ALL', name: 'Todos en una prueba', tag: 'Una prueba, varios rivales', description: 'Todos hacen la misma prueba y se comparan con la misma regla. Una sola clasificación reúne los resultados.', example: 'Por ejemplo, en una carrera de siete personas gana quien hace el menor tiempo.', detail: 'Definí el criterio en las reglas. Al terminar, el organizador o el juez carga el primer puesto y puede agregar el segundo y el tercero.' },
];

export function formatImage(id) {
  const box = (x,y,label,w=110) => `<rect x="${x}" y="${y}" width="${w}" height="38" rx="8"/><text x="${x+w/2}" y="${y+24}">${label}</text>`;
  let content = '';
  if (id === 'DUEL') {
    content = box(35,76,'Participante A',160)+box(285,76,'Participante B',160)+'<text x="240" y="101">VS</text><path d="M115 114V137H365V114 M240 137V160"/>'+box(165,160,'Ganador',150)+'<text x="240" y="42">Un desafío cara a cara</text>';
  } else if (id === 'ROUND_ROBIN') {
    content = '<text x="240" y="30">Cada pareja juega una vez</text>' + [ ['Ronda 1','A vs B · C vs D'],['Ronda 2','A vs C · B vs D'],['Ronda 3','A vs D · B vs C'] ].map((r,i)=>box(60,50+i*56,r[0],115)+box(190,50+i*56,r[1],230)).join('')+'<text x="240" y="235">La tabla se ordena por resultados</text>';
  } else if (id === 'SINGLE_ELIMINATION') {
    content = '<path d="M145 55H190V155H145 M190 105H230 M340 105H365"/>'+box(35,36,'A vs B')+box(35,136,'C vs D')+box(230,86,'Final')+box(365,86,'1.º',75);
  } else if (id === 'DOUBLE_ELIMINATION') {
    content = '<path d="M175 60H222V175H175 M222 117.5H264 M369 117.5H390"/>'+box(30,41,'Ganadores',145)+box(30,156,'Perdedores',145)+box(264,98.5,'Gran final',105)+box(390,98.5,'1.º',55)+'<text x="240" y="225">2 derrotas = eliminación</text>';
  } else if (id === 'SWISS') {
    content = box(45,42,'Ronda 1',150)+box(285,42,'A vs B',150)+box(45,94,'Ronda 2',150)+box(285,94,'Por definir',150)+'<path d="M195 61H285 M195 113H285"/><text x="240" y="174">Emparejamientos por resultados</text><text x="240" y="208">Todos siguen jugando</text>';
  } else {
    content = '<path d="M90 90V115H240V145 M390 90V115H240 M190 90V115 M290 90V115"/>'+['A','B','C','D'].map((n,i)=>box(50+i*100,45,n,80)).join('')+box(155,145,'Clasificación',170);
  }
  return `<svg class="format-diagram" viewBox="0 0 480 250" role="img" aria-label="Ejemplo visual de ${formats.find(f=>f.id===id)?.name}" xmlns="http://www.w3.org/2000/svg"><style>.format-diagram rect{fill:#272447;stroke:#7970c9}.format-diagram text{fill:#efeaff;font:13px sans-serif;text-anchor:middle}.format-diagram path{fill:none;stroke:#a79afc;stroke-width:2}</style>${content}</svg>`;
}


